# Travel interface support

Use the advertised `ui://<host>/poi/{osm_id}` template for a standalone detail view. The host includes the configured port. Read the three `ui://widget/` HTML files as templates populated by MCP tool results. A standalone template read does not run a search.

Use the REST route `GET /api/v1/search/pois` for public discovery. Pass `q` for a name, `poi_type` or comma-separated `poi_types` for the category, and optional `cuisine` or `dietary` lists. MCP uses `query` for the name. Supply an explicit radius for predictable results across transports. The web client uses 10 km. The REST handler delegates an omitted radius to the database.

MCP task management is restricted to administrative MCP sessions. Generic task listing, inspection, result collection and cancellation do not have a public HTTP equivalent. Do not build a REST client by converting MCP tool names to URLs.

The OAuth protected-resource discovery document is available at `/.well-known/oauth-protected-resource`. Preview pages are outside the supported public JSON API. Use `/poi/{osm_id}` for a browser link.
