const { getDocDescriptor, getReadBackParams, mapGet } = require('../../utils');
const get = require('../get');

function createCore(service, data, params, { getCreateParams }) {
  const docDescriptor = getDocDescriptor(service, data);
  const { id, routing } = docDescriptor;
  const createParams = getCreateParams(service, docDescriptor);
  const readBackParams = getReadBackParams(service, params);
  const getParams = {
    ...readBackParams,
    query: { [service.routing]: routing, ...readBackParams.query },
  };
  // Elasticsearch `create` expects _id, whereas index does not.
  // Our `create` supports both forms.
  const method = id !== undefined && !params.upsert ? 'create' : 'index';

  return service.Model[method](createParams).then((result) =>
    params.$noFetch
      ? mapGet(result, service.id, service.meta, service.join)
      : get(service, result._id, getParams),
  );
}

module.exports = createCore;
