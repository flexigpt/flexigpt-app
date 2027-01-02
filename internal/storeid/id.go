// Package storeid validates stable identifiers used in local storage.
package storeid

import "regexp"

const MaxLength = 64

var identifierPattern = regexp.MustCompile(
	`^[a-z0-9][a-z0-9-]{0,63}$`,
)

// Valid reports whether id is a portable storage identifier.
//
// Identifiers are deliberately restricted to lowercase ASCII letters,
// digits, and hyphens to avoid filesystem aliases.
// Display names and document IDs have separate rules.
func Valid(id string) bool {
	return len(id) <= MaxLength && identifierPattern.MatchString(id)
}
