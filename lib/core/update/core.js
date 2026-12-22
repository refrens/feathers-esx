const { removeProps, getDocDescriptor } = require('../../utils');

// The saved document may no longer match the caller's query, so the read after the write keeps
// only what selects fields or locates the document.
function getReadBackParams(service, params) {
  const { query = {} } = params;
  const kept = ['$select', service.routing, service.parent].filter((key) => key in query);

  return {
    ...removeProps(params, 'upsert', 'query'),
    query: Object.fromEntries(kept.map((key) => [key, query[key]])),
  };
}

function updateCore(service, id, data, params, { getUpdateParams }) {
  const { get } = service.core;
  const { query } = service.filterQuery(params);
  const docDescriptor = getDocDescriptor(service, data, query, { [service.id]: id });
  const updateParams = getUpdateParams(service, docDescriptor);
  const readBackParams = getReadBackParams(service, params);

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

module.exports = updateCore;
