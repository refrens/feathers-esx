const { expect } = require('chai');
const { Service } = require('../lib');

/**
 * Runs without an Elasticsearch server, against a stub client. A caller that pages through one
 * result set sends the same `params.esPreference` on every page, so every page reads the same
 * shard copies and tied rows keep one order.
 */
describe('find() preference', () => {
  const makeService = () => {
    const searches = [];
    const Model = {
      helpers: {},
      search: (request) => {
        searches.push(request);
        return Promise.resolve({ hits: { hits: [], total: { value: 0 } } });
      },
    };
    const service = new Service({
      Model,
      esVersion: '6.0',
      elasticsearch: { index: 'people' },
      paginate: { default: 10, max: 50 },
    });
    return { service, searches };
  };

  it('sends params.esPreference as the search preference', async () => {
    const { service, searches } = makeService();

    // eslint-disable-next-line no-underscore-dangle -- the adapter method, no hooks or app needed
    await service._find({ query: {}, esPreference: 'a1b2c3d4e5f60718' });

    expect(searches).to.have.length(1);
    expect(searches[0].preference).to.equal('a1b2c3d4e5f60718');
    expect(searches[0].index).to.equal('people');
  });

  it('sends no preference when the caller gives none', async () => {
    const { service, searches } = makeService();

    // eslint-disable-next-line no-underscore-dangle -- the adapter method, no hooks or app needed
    await service._find({ query: {} });

    expect(searches[0]).to.not.have.property('preference');
  });
});
