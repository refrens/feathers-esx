const { expect } = require('chai');

function get(app, serviceName) {
  describe('get()', () => {
    it('should return only the selected fields when a query is given', () => {
      const service = app.service(serviceName);

      return service
        .create({ name: 'Bob', bio: 'A bio', id: 'BobId' })
        .then(() => service.get('BobId', { query: { name: 'Bob', $select: ['name'] } }))
        .then((result) => {
          expect(result.name).to.equal('Bob');
          expect(result).to.not.have.property('bio');

          return service.remove('BobId');
        });
    });

    it('should get an item with specified parent', () => {
      return app
        .service('aka')
        .get('douglasAka', { query: { parent: 'douglas' } })
        .then((result) => {
          expect(result.name).to.equal('The Master');
        });
    });
  });
}

module.exports = get;
