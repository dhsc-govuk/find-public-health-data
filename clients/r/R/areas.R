#' List areas
#'
#' Calls `GET /v0/areas`, `listAreas` in the API reference.
#'
#' @param area,area_type,parent,boundaries,indicator,q Query parameters of the same name.
#' @returns A tibble, one row per area.
#' @seealso [fphd-package] for how arguments are sent, and where to find the API reference.
#' @family routes
#' @examplesIf !is.null(getOption("fphd.url")) || nzchar(Sys.getenv("FPHD_API_URL"))
#' fphd_areas(q = "durham", area_type = "counties-and-unitary-authorities")
#' @export
fphd_areas <- function(
  area = NULL,
  area_type = NULL,
  parent = NULL,
  boundaries = NULL,
  indicator = NULL,
  q = NULL
) {
  get_table("areas", as.list(environment()))
}

#' Get an area
#'
#' Calls `GET /v0/areas/{code}`, `getArea` in the API reference.
#'
#' @param code The area's code.
#' @returns A list.
#' @seealso [fphd-package] for how arguments are sent, and where to find the API reference.
#' @family routes
#' @examplesIf !is.null(getOption("fphd.url")) || nzchar(Sys.getenv("FPHD_API_URL"))
#' fphd_area("E06000047")$statistical_neighbours$areas
#' @export
fphd_area <- function(code) {
  get_json(c("areas", code))
}

#' List area types
#'
#' Calls `GET /v0/area-types`, `listAreaTypes` in the API reference.
#'
#' @param slug Query parameters of the same name.
#' @returns A tibble, one row per area type.
#' @seealso [fphd-package] for how arguments are sent, and where to find the API reference.
#' @family routes
#' @export
fphd_area_types <- function(slug = NULL) {
  get_table("area-types", as.list(environment()))
}
