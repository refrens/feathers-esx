/* eslint-disable no-underscore-dangle */
const { expect } = require('chai');
const errors = require('@feathersjs/errors');
const { Service } = require('../lib');
const { getCompatVersion } = require('../lib/utils/core');

/**
 * Client 8 sends any param it does not know to the query string, so a request in the legacy
 * shape reaches Elasticsearch with the wrong params and fails. A stub client records every
 * request, and each test checks the shape that left the adapter.
 */
function recordingClient(overrides = {}) {
  const calls = [];
  const record = (method, response) => (request) => {
    calls.push({ method, request });
    return Promise.resolve(typeof response === 'function' ? response(request) : response);
  };
  const getResponse = (request) => ({ _id: request.id, _source: { name: 'x' } });

  return {
    calls,
    Model: {
      helpers: {},
      search: record('search', { hits: { hits: [], total: { value: 0 } } }),
      get: record('get', getResponse),
      mget: record('mget', { docs: [] }),
      index: record('index', (request) => ({ _id: request.id || 'new' })),
      create: record('create', (request) => ({ _id: request.id })),
      update: record('update', (request) => ({ _id: request.id, get: { _source: {} } })),
      delete: record('delete', {}),
      bulk: record('bulk', { items: [] }),
      ...overrides,
    },
  };
}

function makeService(Model, esVersion = '8.19.26', elasticsearch = { index: 'people' }) {
  return new Service({ Model, esVersion, elasticsearch, id: 'id', multi: true });
}

function expectNoLegacyParams(calls) {
  calls.forEach(({ method, request }) => {
    expect(request, `${method} request`).to.not.have.property('body');
    expect(request, `${method} request`).to.not.have.property('type');
    expect(request, `${method} request`).to.not.have.property('parent');
    Object.keys(request).forEach((key) => expect(key, `${method} param`).to.not.match(/[A-Z]/));
  });
}

describe('client 8 request shapes', () => {
  it('refuses a client without helpers, such as the legacy elasticsearch client', () => {
    expect(() => makeService({ search: () => Promise.resolve() })).to.throw(
      'feathers-esx needs an @elastic/elasticsearch 8 Client as Model',
    );
  });

  it('sends the query at the top level and $sort as an array of objects', async () => {
    const { calls, Model } = recordingClient();

    await makeService(Model)._find({ query: { name: 'Bob', $sort: { age: -1, name: 1 } } });

    const { request } = calls[0];
    expect(request.query).to.deep.equal({ bool: { filter: [{ term: { name: 'Bob' } }] } });
    expect(request.sort).to.deep.equal([{ age: 'desc' }, { name: 'asc' }]);
    expectNoLegacyParams(calls);
  });

  it('sends track_total_hits at the top level when configured', async () => {
    const { calls, Model } = recordingClient();

    await makeService(Model, '8.19.26', { index: 'people', trackTotalHits: true })._find({
      query: {},
    });

    expect(calls[0].request.track_total_hits).to.equal(true);
  });

  it('sends document for single create, index and update', async () => {
    const { calls, Model } = recordingClient();
    const service = makeService(Model);

    await service._create({ id: 'a', name: 'A' });
    await service._create({ id: 'b', name: 'B' }, { upsert: true });
    await service._update('c', { name: 'C' });

    const writes = calls.filter(({ method }) => ['create', 'index'].includes(method));
    expect(writes.map(({ method }) => method)).to.deep.equal(['create', 'index', 'index']);
    writes.forEach(({ request }) => expect(request.document).to.have.property('name'));
    expectNoLegacyParams(calls);
  });

  it('sends doc at the top level for patch', async () => {
    const { calls, Model } = recordingClient();

    await makeService(Model)._patch('a', { name: 'A2' });

    const { request } = calls.find(({ method }) => method === 'update');
    expect(request.doc).to.deep.equal({ name: 'A2' });
    expectNoLegacyParams(calls);
  });

  it('sends operations for bulk create, patch and remove, and docs for mget', async () => {
    const found = {
      hits: {
        total: { value: 1 },
        hits: [{ _id: 'a', _source: { name: 'A' }, _index: 'people' }],
      },
    };
    const { calls, Model } = recordingClient({
      search: (request) => {
        calls.push({ method: 'search', request });
        return Promise.resolve(found);
      },
      bulk: (request) => {
        calls.push({ method: 'bulk', request });
        const actions = request.operations.filter((op) =>
          ['index', 'create', 'update', 'delete'].includes(Object.keys(op)[0]),
        );
        return Promise.resolve({
          items: actions.map((op) => {
            const action = Object.keys(op)[0];
            return { [action]: { _id: 'a', status: action === 'index' ? 201 : 200 } };
          }),
        });
      },
    });
    const service = makeService(Model);

    await service._create([{ id: 'a', name: 'A' }], { upsert: true });
    await service._patch(null, { name: 'A2' }, { query: {} });
    await service._remove(null, { query: {} });

    const bulks = calls.filter(({ method }) => method === 'bulk');
    expect(bulks).to.have.length(3);
    bulks.forEach(({ request }) => expect(request.operations).to.be.an('array').that.is.not.empty);
    expect(calls.find(({ method }) => method === 'mget').request.docs).to.be.an('array');
    expectNoLegacyParams(calls);
  });

  it('routes 5.0-path writes by the parent instead of sending a parent param', async () => {
    const { calls, Model } = recordingClient();
    const service = new Service({
      Model,
      esVersion: '5.0',
      elasticsearch: { index: 'people' },
      id: 'id',
      parent: 'parent',
      multi: true,
    });

    await service._create({ id: 'a', parent: 'p1', name: 'A' });
    await service._create([{ id: 'b', parent: 'p2', name: 'B' }]);

    expect(calls.find(({ method }) => method === 'create').request.routing).to.equal('p1');
    const bulk = calls.find(({ method }) => method === 'bulk').request;
    expect(bulk.operations[0]).to.deep.equal({ create: { _id: 'b', routing: 'p2' } });
    expectNoLegacyParams(calls);
  });
});

describe('read-back after a write', () => {
  const upsert = { upsert: true };

  it('reads an upserted document back by its routing and drops the caller filter', async () => {
    const { calls, Model } = recordingClient();

    await makeService(Model)._update(
      'a',
      { name: 'A' },
      { ...upsert, query: { _routing: 'r1', name: 'other' } },
    );

    expect(calls.map(({ method }) => method)).to.deep.equal(['index', 'get']);
    expect(calls[1].request).to.include({ id: 'a', routing: 'r1' });
  });

  it('uses the routing in data when the query has none', async () => {
    const { calls, Model } = recordingClient();

    await makeService(Model)._update('a', { name: 'A', _routing: 'r2' }, { ...upsert });

    expect(calls.map(({ request }) => request.routing)).to.deep.equal(['r2', 'r2']);
  });
});

describe('esVersion parsing', () => {
  it('reads the major and minor of a full server version', () => {
    expect(getCompatVersion(['5.0', '6.0'], '8.8.1')).to.equal('6.0');
    expect(getCompatVersion(['5.0', '6.0'], '8.19.26')).to.equal('6.0');
    expect(getCompatVersion(['5.0', '6.0'], '6.0')).to.equal('6.0');
    expect(getCompatVersion(['5.0', '6.0'], '5.0')).to.equal('5.0');
  });

  it('keeps 5.0 when esVersion is unset or unreadable', () => {
    expect(getCompatVersion(['5.0', '6.0'], undefined)).to.equal('5.0');
    expect(getCompatVersion(['5.0', '6.0'], 'latest')).to.equal('5.0');
  });
});

describe('error mapping', () => {
  const responseError = (statusCode, error) =>
    Object.assign(new Error('boom'), { statusCode, meta: { body: { error } } });

  it('maps the status code to the Feathers error and keeps only the ES error as data', async () => {
    const esError = { type: 'version_conflict_engine_exception', reason: 'conflict' };
    const { Model } = recordingClient({
      index: () => Promise.reject(responseError(409, esError)),
    });

    const err = await makeService(Model)
      ._create({ name: 'A' })
      .then(
        () => null,
        (e) => e,
      );

    expect(err).to.be.instanceOf(errors.Conflict);
    expect(err.data).to.deep.equal(esError);
  });

  it('maps a 429 queue rejection to Unavailable', async () => {
    const esError = { type: 'es_rejected_execution_exception', reason: 'queue full' };
    const { Model } = recordingClient({
      bulk: () => Promise.reject(responseError(429, esError)),
    });

    const err = await makeService(Model)
      ._create([{ name: 'A' }])
      .then(
        () => null,
        (e) => e,
      );

    expect(err).to.be.instanceOf(errors.Unavailable);
    expect(err.data).to.deep.equal(esError);
  });

  it('names the error when a refused connection has no message', async () => {
    const refused = Object.assign(new Error(''), { name: 'ConnectionError' });
    const { Model } = recordingClient({ get: () => Promise.reject(refused) });

    const err = await makeService(Model)
      ._get('any')
      .then(
        () => null,
        (e) => e,
      );

    expect(err).to.be.instanceOf(errors.GeneralError);
    expect(err.message).to.equal('ConnectionError');
  });

  it('keeps the status code of a rejection with no message and no body', async () => {
    const tooLarge = Object.assign(new Error(''), { name: 'ResponseError', statusCode: 413 });
    const { Model } = recordingClient({ bulk: () => Promise.reject(tooLarge) });

    const err = await makeService(Model)
      ._create([{ name: 'A' }])
      .then(
        () => null,
        (e) => e,
      );

    expect(err).to.be.instanceOf(errors.GeneralError);
    expect(err.message).to.equal('ResponseError 413');
  });

  it('maps a 404 on a single id to NotFound', async () => {
    const { Model } = recordingClient({ get: () => Promise.reject(responseError(404, {})) });

    const err = await makeService(Model)
      ._get('missing')
      .then(
        () => null,
        (e) => e,
      );

    expect(err).to.be.instanceOf(errors.NotFound);
    expect(err.message).to.equal("No record found for id 'missing'");
  });
});
/* eslint-enable no-underscore-dangle */
