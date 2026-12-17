#' Find areas
#'
#' Calls `/v0/areas`, which lists a summary of each area.
#'
#' @inheritParams fphd_data
#' @param indicator Only areas with data for any of these indicators, by short id.
#' @param q Search text. Matches areas by name and code.
#' @returns A tibble, one row per area.
#' @examples
#' \dontrun{
#' fphd_areas(q = "durham", area_type = "counties-and-unitary-authorities")
#' }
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
#' Calls `/v0/areas/{code}`, which returns an area with its parents and statistical
#' neighbours.
#'
#' @param code The area's GSS or NHS code.
#' @returns A list.
#' @examples
#' \dontrun{
#' fphd_area("E06000047")$statistical_neighbours$areas
#' }
#' @export
fphd_area <- function(code) {
  get_json(c("areas", code))
}

#' List area types
#'
#' Calls `/v0/area-types`. An area type is a level of geography, such as regions.
#'
#' @param slug Only these area types, by slug.
#' @returns A tibble, one row per area type.
#' @export
fphd_area_types <- function(slug = NULL) {
  get_table("area-types", as.list(environment()))
}
