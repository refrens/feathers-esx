/* eslint-disable import/no-dynamic-require */
/* eslint-disable no-use-before-define */
/* eslint-disable import/no-extraneous-dependencies */
const { Client } = require('@elastic/elasticsearch');
const { getCompatVersion, getCompatProp } = require('../lib/utils/core');

let apiVersion = null;
let client = null;
const schemaVersions = ['8.0'];

const compatVersion = getCompatVersion(schemaVersions, getApiVersion());
const compatSchema = require(`./schema-${compatVersion}`);

function getServiceConfig(serviceName) {
  const configs = {
    '5.0': {
      index: 'test',
      type: serviceName,
    },
    '6.0': {
      index: serviceName === 'aka' ? 'test-people' : `test-${serviceName}`,
      type: 'doc',
    },
    '7.0': {
      index: serviceName === 'aka' ? 'test-people' : `test-${serviceName}`,
      type: '_doc',
    },
    '8.0': {
      index: serviceName === 'aka' ? 'test-people' : `test-${serviceName}`,
    },
  };

  return { refresh: true, ...getCompatProp(configs, getApiVersion()) };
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
  const index = compatSchema.map((indexSetup) => indexSetup.index);

  return getClient()
    .indices.delete({ index })
    .catch((err) => err.statusCode !== 404 && Promise.reject(err));
}

function createSchema() {
  return compatSchema.reduce(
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
/* eslint-enable import/no-dynamic-require */
/* eslint-enable no-use-before-define */
/* eslint-enable import/no-extraneous-dependencies */
