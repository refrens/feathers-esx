const updateCore = require('./core');

function getUpdateParams(service, docDescriptor) {
  const { id, routing, doc } = docDescriptor;

  return {
    id: String(id),
    routing,
    document: doc,
    ...service.esParams,
  };
}

function update(...args) {
  return updateCore(...args, { getUpdateParams });
}

module.exports = update;
