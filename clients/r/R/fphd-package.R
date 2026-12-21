#' fphd: Find Public Health Data API client
#'
#' Each function calls one route of version 0 of the Find Public Health Data API. Tables come
#' back as tibbles, read from the API's CSV. Single resources, such as one indicator's
#' metadata, come back as lists, read from its JSON. The package doesn't process the data
#' further.
#'
#' Version 0 of the API can change without notice until private beta ends.
#'
#' @section Arguments:
#' Each function's help page names the route it calls and the route's operation in the API
#' reference. The reference is the OpenAPI document at `/v0/openapi.yaml` on the API's address, and
#' describes every parameter and column.
#'
#' A function's arguments are its route's parameters, with the same names:
#'
#' - An argument left as `NULL`, the default, is left out of the request.
#' - A vector becomes a comma-separated list, so `area = c("E06000047", "E92000001")` is
#'   `area=E06000047,E92000001`.
#' - An empty string is sent as it is. In a dimension's argument, it keeps the rows not broken down
#'   by that dimension, so `sex = ""` is persons only and `sex = c("m", "")` is males and persons.
#' - A `Date` is sent as `YYYY-MM-DD`.
#'
#' @section Configuration:
#' Start each script with [fphd_config()], which sets the API's address, your credentials and any
#' proxy. The package has no default address. The address and credentials you leave out of
#' [fphd_config()] come from environment variables instead: `FPHD_API_URL`, `FPHD_API_USERNAME`
#' and `FPHD_API_PASSWORD`. Without a proxy, requests use the one in `https_proxy`, if it is set.
#'
#' @section Errors:
#' The API rejects a request it would otherwise have to guess at, such as one with a date
#' that doesn't exist. The error message gives its explanation. A filter that matches nothing
#' returns an empty tibble.
#'
#' @seealso [fphd_config()] to configure the package.
#' @keywords internal
"_PACKAGE"
