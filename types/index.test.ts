/* eslint-disable import/no-named-default */
/* eslint-disable import/no-unresolved */
/* eslint-disable import/no-extraneous-dependencies */
import { default as service } from 'feathers-esx';
import { Client } from '@elastic/elasticsearch';

// eslint-disable-next-line @typescript-eslint/no-unused-vars
const messageService = service({
  Model: new Client({ node: 'http://localhost:9200' }),
  paginate: {
    default: 10,
    max: 50,
  },
  elasticsearch: {
    index: 'test',
  },
  esVersion: '8.19.26',
});
/* eslint-enable import/no-named-default */
/* eslint-enable import/no-unresolved */
/* eslint-enable import/no-extraneous-dependencies */
