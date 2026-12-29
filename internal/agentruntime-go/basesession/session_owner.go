package basesession

import "strings"

// DefaultSessionOwner identifies ordinary Sessions that have no more specific
// controller owner. It is intentionally generic and is not Chat-specific.
const (
	DefaultSessionOwner SessionOwner = "genericsession"
)

// SessionOwner identifies the controller that creates and presents a Session.
// It is not a user identity, authorization principal, workflow target, or
// metadata namespace.
type SessionOwner string

// NormalizeSessionOwner gives new and legacy Sessions one stable generic
// owner without requiring callers to send an owner value.
func NormalizeSessionOwner(value SessionOwner) SessionOwner {
	value = SessionOwner(strings.TrimSpace(string(value)))
	if value == "" {
		return DefaultSessionOwner
	}
	return value
}

func (v SessionOwner) Normalized() SessionOwner {
	return NormalizeSessionOwner(v)
}

func (v SessionOwner) String() string {
	return string(v)
}
