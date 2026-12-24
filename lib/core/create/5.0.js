const createCore = require('./core');

function getCreateParams(service, docDescriptor) {
  const { id, routing, doc } = docDescriptor;

  return { id, routing, document: doc, ...service.esParams };
}

function create(...args) {
  return createCore(...args, { getCreateParams });
}

module.exports = create;
