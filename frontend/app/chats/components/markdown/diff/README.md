# Interactive diff path candidates

## Goal

Provide useful absolute target-path suggestions for an interactive diff without allowing model output, frontend inference, or stale conversation state to select arbitrary filesystem locations.

The candidate cache is a convenience layer for the user interface. It is not an authorization system and it is not a patch-application engine.

## Authority and responsibility

The backend is authoritative for:

- Filesystem access.
- Path validation.
- Rename semantics.
- Patch parsing.
- Fuzzy matching.
- Hunk applicability.
- Dry-run status.
- Apply status.
- Final resolved target paths.

The frontend is a presentation and ease-of-use layer only.

The frontend can:

- Collect literal path evidence from approved conversation sources.
- Present absolute path candidates.
- Send a constrained request containing candidate paths.
- Prevent an unconstrained UI request when it cannot supply a valid target scope.
- Display backend results.

The frontend must not:

- Search the filesystem.
- Resolve symlinks.
- Expand globs.
- Evaluate regular expressions.
- Infer a target from a basename alone when no literal candidate exists.
- Rewrite a patch.
- Validate patch applicability.
- Convert a backend success into a frontend failure.
- Treat a frontend candidate as backend authorization.

## Functional requirements

### Conversation timeline scope

- Candidate evidence belongs to one conversation.
- Candidate evidence is available only at or after its source timeline position.
- A later user message must not affect an earlier assistant diff.
- Candidates accumulate across all preceding user messages in the same conversation.
- A different conversation must not share path evidence.
- Editing a user message replaces that message contribution.
- Removing a user message removes its contribution.

### Candidate sources

Only these sources can contribute candidate paths:

- Literal absolute paths in user message text.
- Durable file and image attachment handles, using `origPath` before `path`.
- Durable user attachment references, including `AttachmentReference.handle`
  and references or handle collections preserved inside a loaded user-input
  envelope such as `submission.input.message`.
- Settled Tool-call arguments.
- Explicit manual absolute targets.

Handle paths are immutable backend-captured metadata. They can contribute
targets for both new and loaded user messages. Labels and names cannot.
A historical handle with neither `origPath` nor `path` cannot contribute a
target unless a saved local attachment reference supplies an absolute path.
Such a message otherwise needs a manual absolute target.

The frontend must not inspect these as candidate evidence:

- Assistant prose.
- Generated diff text.
- Tool choices.
- Tool outputs.
- Tool result text.
- Attachment contents.
- Query, pattern, glob, regex, result, output, or content argument fields.

### Lazy population

Candidate extraction must not run during:

- Streaming assistant output.
- Provisional local user-submission state.
- Ordinary message rendering.
- Markdown rendering.
- Scrolling.
- Opening a details modal.

Candidate extraction can run only when a user action requires it:

- A backend-admitted user message can remain `InProgress` while later
  Workflow, Tool, or response work runs. Its saved attachment handles and
  references are immutable at that timeline position and can be read during Review.
- Provisional local attachment state, streaming user text, and unsettled Tool
  arguments are never used as evidence.
- Review.
- Review all.
- Review file.
- First hunk review.
- A committed manual target.

Each unchanged relevant message is parsed at most once while its contribution remains in the bounded path-only cache.

### Manual targets

- A manual target must be an absolute literal path.
- A manual target becomes candidate evidence for the reviewed assistant message and later timeline positions.
- A manual target does not affect earlier diffs.
- A manual target is associated with the nearest preceding user message.
- A backend-admitted preceding user message can still be `InProgress`.
- Editing that user message invalidates the associated manual target.
- A manual target contributes non-root parent directories.

### Absolute-path requirement

- All selectable and submitted targets must be absolute.
- Filesystem roots are never candidate directories.
- Relative manual overrides are rejected.
- Traversal segments are rejected.
- Pattern-like manual values are rejected.

Examples of excluded roots:

- `/`
- `C:/`
- `//server/share`

## Candidate resolution

Path matching is lexical. It does not inspect the filesystem.

A non-empty priority phase stops lower-priority phases. If a phase has several candidates, the UI presents those candidates and does not continue to a lower-priority phase.

The same priority order applies to added files, modified files, and deleted files.

### Priority 1: exact absolute known file

For an absolute patch path, use an exact known file candidate first.

Example: `/repo/src/file.ts` matches only `/repo/src/file.ts`.

### Priority 2: exact absolute known parent directory

If no exact absolute file candidate exists, use an exact known parent directory.

Example:

- Known directory: `/repo/src`
- Patch path: `/repo/src/new-file.ts`
- Candidate target: `/repo/src/new-file.ts`

The known directory must equal the normalized parent directory. A broader ancestor does not authorize a deeper unknown directory.

### Priority 3: literal relative file suffix

For a relative patch path, match a known absolute file only when its complete literal suffix matches.

Example:

- Known file: `/workspace/project/src/file.ts`
- Patch path: `src/file.ts`
- Candidate target: `/workspace/project/src/file.ts`

An unknown absolute patch path must never suffix-match a file from another root.

### Priority 4: literal relative parent-directory suffix

If no relative file suffix matches, a known directory can ground the path.

Example:

- Known directory: `/workspace/project/src`
- Patch path: `src/new-file.ts`
- Candidate target: `/workspace/project/src/new-file.ts`

A bare unknown filename has no directory fallback.

## Review and apply behavior

- Review sends a backend dry-run request.
- Apply sends a backend write request.
- Candidate paths are absolute strings only.
- A frontend target override is only a selected candidate. It is not proof that the patch applies.
- If the frontend cannot create a constrained target request, it shows `Needs info`.
- The backend determines whether a constrained request is applicable, blocked, already applied, or applied.
- Backend status remains the displayed authority.

Rename requests include candidate paths for both the source and destination when they can be inferred. The backend must validate both locations against the supplied candidate set.

## Footprint

The long-lived conversation cache retains only:

- Normalized path strings.
- A directory/file flag.
- Small message and target fingerprints.

It does not retain conversation messages, attachments, Tool calls, Tool outputs, or input object graphs.

The controller runtime receives path snapshots only. It does not retain a callback into the conversation timeline.

The mounted review source retains a small prefix fingerprint for freshness.
Garbage collection of an older projection does not invalidate an unchanged review.

The cache is bounded by:

- Maximum candidate count.
- Maximum retained path references.
- Maximum retained path characters.
- Maximum conversation cache count.

When the retained path-only budget is full, old parsed contributions can be evicted and rebuilt lazily on a later review.

## Performance requirements

- Repeated review of the same unchanged message and file set reuses one weakly keyed prepared snapshot.
- Path snapshots contain references to path strings, not copied message data.
- Review preparation includes all already parsed blocks in the message.
- A prepared snapshot updates all existing controllers before the requested review.
- Exact matches stop older history extraction when all reviewed files have terminal matches.
- Relative directory fallback does not stop older extraction because an older literal file match has higher priority.
- No cache update occurs from scrolling or streaming.

## User experience requirements

- Before first review, target UI explains that Review loads candidates from conversation history.
- When no candidate matches, target UI explains that a manual absolute target or more information is needed.
- Pending hunk review uses warning styling.
- Opening hunk inspection triggers the first hunk review automatically.
- Relative overrides, roots, and pattern-like values show a clear warning and are never submitted.

## Invariant checks

`__tests__/diff_path_cache.test.ts` is the Vitest suite for:

- Absolute-only normalization.
- Root and traversal exclusion.
- Manual path restrictions.
- Candidate priority order.
- Relative suffix and directory behavior.
- Timeline isolation.
- Future-message exclusion.
- Edit replacement.
- Manual target invalidation on edit.
- Lazy construction and repeated-review reuse.
- Tool-call inclusion.
- Streaming Tool-call exclusion.
- Tool choice and Tool output exclusion.
- Durable attachment-reference inclusion.
- Path-only snapshot shape.
- Bounded retained path evidence.

The suite must remain under the normal Vitest discovery path.

`__tests__/diff_attachment_review.test.ts` also covers admitted and loaded
handle targets, backend request constraints, garbage-collection-independent
freshness, and evidence consistency across file and block reviews.
