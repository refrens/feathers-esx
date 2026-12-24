/* eslint-disable import/no-extraneous-dependencies */
const { Client } = require('@elastic/elasticsearch');
const schema = require('./schema-8.0');

let apiVersion = null;
let client = null;

function getServiceConfig(serviceName) {
  return {
    refresh: true,
    index: serviceName === 'aka' ? 'test-people' : `test-${serviceName}`,
  };
}

function getApiVersion() {
  if (!apiVersion) {
    const esVersion = process.env.ES_VERSION || '8.19.0';
    const [major, minor] = esVersion.split('.').slice(0, 2);

    apiVersion = `${major}.${minor}`;
  }

  return apiVersion;
}

function getClient() {
  if (!client) {
    client = new Client({ node: process.env.ES_URL || 'http://localhost:9200' });
  }

  return client;
}

function deleteSchema() {
  const index = schema.map((indexSetup) => indexSetup.index);

  return getClient()
    .indices.delete({ index })
    .catch((err) => err.statusCode !== 404 && Promise.reject(err));
}

function createSchema() {
  return schema.reduce(
    (result, indexSetup) => result.then(() => getClient().indices.create(indexSetup)),
    Promise.resolve(),
  );
}

function resetSchema() {
  return deleteSchema().then(createSchema);
}

module.exports = {
  getApiVersion,
  getClient,
  getServiceConfig,
  resetSchema,
  deleteSchema,
  createSchema,
};
/* eslint-enable import/no-extraneous-dependencies */
