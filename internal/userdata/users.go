package userdata

import (
	"context"
	"fmt"
	"sort"
	"strings"

	"github.com/flexigpt/flexigpt-app/internal/storeid"
)

func (s *Store) ensureDefaultUser() error {
	raw, err := s.users.GetAll(true)
	if err != nil {
		return err
	}

	name, ok := raw[DefaultUserID].(string)
	if ok && name == DefaultUserName {
		return nil
	}

	return s.users.SetKey(
		[]string{DefaultUserID},
		DefaultUserName,
	)
}

func (s *Store) resolveUser(
	userID string,
) (User, error) {
	if userID == "" || userID == DefaultUserID {
		return defaultUser(), nil
	}

	if !storeid.Valid(userID) {
		return User{}, fmt.Errorf(
			"%w: invalid userId %q",
			ErrInvalidArgument,
			userID,
		)
	}

	raw, err := s.users.GetAll(true)
	if err != nil {
		return User{}, fmt.Errorf(
			"read user registry: %w",
			err,
		)
	}

	value, exists := raw[userID]
	if !exists {
		return User{}, fmt.Errorf(
			"%w: %s",
			ErrUserNotFound,
			userID,
		)
	}

	name, ok := value.(string)
	if !ok || strings.TrimSpace(name) == "" {
		return User{}, fmt.Errorf(
			"%w: invalid user %q",
			ErrInvalidStoredData,
			userID,
		)
	}

	return User{
		ID:   userID,
		Name: name,
	}, nil
}

func (s *Store) GetUser(
	_ context.Context,
	request *GetUserRequest,
) (*GetUserResponse, error) {
	userID := ""
	if request != nil {
		userID = request.UserID
	}

	user, err := s.resolveUser(userID)
	if err != nil {
		return nil, err
	}

	return &GetUserResponse{
		Body: &user,
	}, nil
}

func (s *Store) GetUsers(
	_ context.Context,
	_ *GetUsersRequest,
) (*GetUsersResponse, error) {
	raw, err := s.users.GetAll(true)
	if err != nil {
		return nil, fmt.Errorf(
			"read user registry: %w",
			err,
		)
	}

	users := []User{defaultUser()}

	for id, value := range raw {
		if id == DefaultUserID {
			continue
		}

		name, ok := value.(string)
		if !storeid.Valid(id) ||
			!ok ||
			strings.TrimSpace(name) == "" {
			return nil, fmt.Errorf(
				"%w: invalid user %q",
				ErrInvalidStoredData,
				id,
			)
		}

		users = append(users, User{
			ID:   id,
			Name: name,
		})
	}

	// Keep the default user first.
	additionalUsers := users[1:]

	sort.Slice(additionalUsers, func(i, j int) bool {
		return additionalUsers[i].ID < additionalUsers[j].ID
	})

	return &GetUsersResponse{
		Body: users,
	}, nil
}

func (s *Store) PutUser(
	_ context.Context,
	request *PutUserRequest,
) (*PutUserResponse, error) {
	if request == nil || request.Body == nil {
		return nil, ErrInvalidArgument
	}

	user := *request.Body
	user.Name = strings.TrimSpace(user.Name)

	if user.ID == DefaultUserID {
		return nil, ErrDefaultUser
	}

	if !storeid.Valid(user.ID) || user.Name == "" {
		return nil, fmt.Errorf(
			"%w: valid user id and name are required",
			ErrInvalidArgument,
		)
	}

	if err := s.users.SetKey(
		[]string{user.ID},
		user.Name,
	); err != nil {
		return nil, fmt.Errorf(
			"save user %q: %w",
			user.ID,
			err,
		)
	}

	return &PutUserResponse{}, nil
}
