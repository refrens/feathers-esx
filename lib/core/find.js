const { parseQuery, mapFind } = require('../utils');

const MAX_RESULT_WINDOW = 10000;

// Elasticsearch rejects from + size above the window. At or past it the size stays 1, so the
// caller gets that error and not an empty page that looks like the end of the data.
function getSize({ $limit, $skip }, paginate) {
  if (paginate !== false || $limit) return $limit;

  return Math.max(MAX_RESULT_WINDOW - $skip, 1);
}

function find(service, params) {
  const { filters, query, paginate } = service.filterQuery(params);
  const esQuery = parseQuery(query, service.id);
  const findParams = {
    _source: filters.$select,
    from: filters.$skip,
    // `paginate: false` with no `$limit` leaves size undefined, so ES applies its default of 10
    // and a full export silently returns 10 rows.
    size: getSize(filters, paginate),
    sort: filters.$sort,
    query: esQuery ? { bool: esQuery } : undefined,
    // Elasticsearch stops counting matches at 10,000 by default and reports
    // { value: 10000, relation: 'gte' }, so any paginated result set larger than that
    // reports a wrong `total`. Opt in per service via `elasticsearch.trackTotalHits`.
    ...(service.esOptions && service.esOptions.trackTotalHits !== undefined
      ? { track_total_hits: service.esOptions.trackTotalHits }
      : {}),
    ...service.esParams,
    // One paged traversal must read the same shard copies on every page: two copies of a shard can
    // order rows that tie on `_score` and the sort differently, so a row could repeat or go missing
    // at a page boundary. The caller sends the same `params.esPreference` string on each page.
    ...(params.esPreference ? { preference: params.esPreference } : {}),
  };

  // The `refresh` param is not recognised for search in Es.
  delete findParams.refresh;

  return service.Model.search(findParams).then((result) =>
    mapFind(
      result,
      service.id,
      service.meta,
      service.join,
      filters,
      !!(paginate && paginate.default),
    ),
  );
}

module.exports = find;
