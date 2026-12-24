/* eslint-disable no-use-before-define */
const errors = require('@feathersjs/errors');
const { AdapterService } = require('@feathersjs/adapter-commons');
const makeDebug = require('debug');

const debug = makeDebug('feathers-elasticsearch');

const core = require('./core');

class Service extends AdapterService {
  constructor(options) {
    if (typeof options !== 'object') {
      throw new Error('Elasticsearch options have to be provided');
    }

    if (!options.Model) {
      throw new Error('Elasticsearch `Model` (client) needs to be provided');
    }

    if (typeof options.Model.helpers !== 'object') {
      throw new Error('feathers-esx needs an @elastic/elasticsearch 8 Client as Model');
    }

    // `esParams` is spread verbatim into EVERY Elasticsearch request (search, bulk, index,
    // get, ...). Client 8 sends any key it does not recognise straight through as a
    // query-string param, and Elasticsearch then rejects the request with
    // `unrecognized parameter`. So behaviour options must be separated out here and kept
    // out of esParams - they are exposed as `esOptions` instead.
    const { trackTotalHits, versionField, ...esRequestParams } = options.elasticsearch || {};

    validateEsParams(esRequestParams);

    super({
      id: '_id',
      parent: '_parent',
      routing: '_routing',
      meta: '_meta',
      esParams: { refresh: false, ...esRequestParams },
      esOptions: { trackTotalHits, versionField },
      whitelist: [
        '$prefix',
        '$wildcard',
        '$regexp',
        '$exists',
        '$missing',
        '$all',
        '$match',
        '$phrase',
        '$phrase_prefix',
        '$and',
        '$sqs',
        '$child',
        '$parent',
        '$nested',
        '$fields',
        '$path',
        '$type',
        '$query',
        '$operator',
      ],
      ...options,
    });

    // Alias getters for options
    ['Model', 'parent', 'routing', 'meta', 'join', 'esVersion', 'esParams', 'esOptions'].forEach(
      (name) =>
        Object.defineProperty(this, name, {
          get() {
            return this.options[name];
          },
        }),
    );

    this.core = core(options.esVersion);
  }

  filterQuery(params = {}) {
    const result = super.filterQuery(params);

    // eslint-disable-next-line no-restricted-globals
    if (result.filters.$skip === undefined || isNaN(result.filters.$skip)) {
      result.filters.$skip = 0;
    }

    if (result.filters.$select === undefined) {
      result.filters.$select = true;
    }

    if (typeof result.filters.$sort === 'object') {
      result.filters.$sort = Object.keys(result.filters.$sort).map((key) => ({
        [key]: result.filters.$sort[key] > 0 ? 'asc' : 'desc',
      }));
    }

    return result;
  }

  // GET
  _find(params = {}) {
    return this.core.find(this, params).catch(errorHandler);
  }

  // GET
  _get(id, params = {}) {
    return this.core.get(this, id, params).catch((error) => errorHandler(error, id));
  }

  // POST
  // Supports single and bulk creation, with or without id specified.
  _create(data, params = {}) {
    // Check if we are creating single item.
    if (!Array.isArray(data)) {
      return this.core
        .create(this, data, params)
        .catch((error) => errorHandler(error, data[this.id]));
    }

    return this.core.createBulk(this, data, params).catch(errorHandler);
  }

  // PUT
  // Supports single item update.
  _update(id, data, params = {}) {
    return this.core.update(this, id, data, params).catch((error) => errorHandler(error, id));
  }

  // PATCH
  // Supports single and bulk patching.
  _patch(id, data, params = {}) {
    // Check if we are patching single item.
    if (id !== null) {
      return this.core.patch(this, id, data, params).catch((error) => errorHandler(error, id));
    }

    return this.core.patchBulk(this, data, params).catch(errorHandler);
  }

  // DELETE
  // Supports single and bulk removal.
  _remove(id, params = {}) {
    if (id !== null) {
      return this.core.remove(this, id, params).catch((error) => errorHandler(error, id));
    }

    return this.core.removeBulk(this, params).catch(errorHandler);
  }

  // Interface to leverage functionality provided in elasticsearchJS
  raw(method, params = {}) {
    if (typeof method === 'undefined') {
      return Promise.reject(new errors.MethodNotAllowed('params.method must be defined.')).catch(
        errorHandler,
      );
    }

    return this.core.raw(this, method, params).catch(errorHandler);
  }
}

function validateEsParams(esParams) {
  if ('type' in esParams) {
    throw new Error(
      'elasticsearch.type is not supported: Elasticsearch 8 has no mapping types. Remove it.',
    );
  }

  const badKey = Object.keys(esParams).find((key) => key === 'body' || /[A-Z]/.test(key));

  if (badKey) {
    throw new Error(
      `elasticsearch.${badKey} is not a valid request param: use snake_case Elasticsearch params.`,
    );
  }
}

function errorHandler(error, id) {
  if (error instanceof errors.FeathersError) {
    throw error;
  }

  const { statusCode } = error;
  // Client 8 leaves the message empty on some ConnectionErrors and on a response with no body.
  const message = error.message || [error.name, statusCode].filter(Boolean).join(' ');

  if (statusCode === 404 && id !== undefined) {
    throw new errors.NotFound(`No record found for id '${id}'`);
  }

  const data = error.meta && error.meta.body ? error.meta.body.error : undefined;

  // A 429 is Elasticsearch rejecting work under load (full write or search queue), not a
  // caller sending too much, so it maps to the retryable 503.
  if (statusCode === 429) {
    throw new errors.Unavailable(message, data);
  }

  if (errors[statusCode]) {
    throw new errors[statusCode](message, data);
  }

  throw new errors.GeneralError(message, data);
}

module.exports = function init(options) {
  debug('Initializing feathers-elasticsearch plugin');
  return new Service(options);
};

module.exports.Service = Service;
/* eslint-enable no-use-before-define */
