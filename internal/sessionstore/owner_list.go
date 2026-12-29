package sessionstore

import (
	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	"github.com/flexigpt/mapstore-go"
)

func sessionListItemMatchesOwner(
	item SessionListItem,
	owner basesession.SessionOwner,
) bool {
	return basesession.NormalizeSessionOwner(item.Owner) ==
		basesession.NormalizeSessionOwner(owner)
}

// listSessionsForOwnerLocked creates exact owner-filtered chronological pages.
// The main index remains the source for recent-session ordering. FTS is used
// only for textual search and cannot replace this chronological index.
func (s *Store) listSessionsForOwnerLocked(
	request ListSessionsRequest,
	owner basesession.SessionOwner,
) (SessionPage, error) {
	limit := normalizePageSize(request.PageSize)
	token := request.PageToken
	items := make([]SessionListItem, 0, limit)

	for len(items) < limit {
		entries, next, err := s.index.ListFiles(
			mapstore.ListingConfig{
				SortOrder: mapstore.SortOrderDescending,
				PageSize:  1,
			},
			token,
		)
		if err != nil {
			return SessionPage{}, err
		}
		if len(entries) == 0 {
			return SessionPage{
				Items:         items,
				NextPageToken: next,
			}, nil
		}

		token = next
		filename := filepathBase(entries[0].BaseRelativePath)
		record, readErr := s.readIndexFile(filename)
		if readErr != nil {
			return SessionPage{}, readErr
		}
		if sessionListItemMatchesOwner(record.Item, owner) {
			items = append(items, record.Item)
		}

		if token == "" {
			break
		}
	}

	return SessionPage{
		Items:         items,
		NextPageToken: token,
	}, nil
}
