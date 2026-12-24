const { removeProps, getDocDescriptor, getReadBackParams } = require('../utils');

function update(service, id, data, params) {
  const { get } = service.core;
  const { query } = service.filterQuery(params);
  const { routing, doc } = getDocDescriptor(service, data, query);
  const updateParams = {
    id: String(id),
    routing,
    document: doc,
    ...service.esParams,
  };
  const readBackParams = getReadBackParams(service, params, routing);

  if (params.upsert) {
    return service.Model.index(updateParams).then((result) =>
      get(service, result._id, readBackParams),
    );
  }

  const getParams = Object.assign(removeProps(params, 'query'), {
    query: { $select: false, ...params.query },
  });

  // The first get is a bit of an overhead, as per the spec we want to update only existing elements.
  return get(service, id, getParams)
    .then(() => service.Model.index(updateParams))
    .then((result) => get(service, result._id, readBackParams));
}

module.exports = update;
