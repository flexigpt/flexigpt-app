import type { DiffAnchor, DiffFile, DiffLocation } from '@/appsdk/app/components/diff/unified_diff';

export const REVIEW_SESSION_OWNER = 'reviewer';
export const NEW_REVIEW_TITLE = 'New review';
export const REVIEW_TEMPLATE_TAG = 'codereviewer';

export type ReviewProvider = 'github' | 'gitlab';

export type GitReviewMode = 'unstaged' | 'staged' | 'branch' | 'range';

export type ReviewSource =
	| {
			kind: 'url';
			url: string;
	  }
	| {
			kind: 'git';
			root: string;
			mode: GitReviewMode;
			base?: string;
			head?: string;
	  }
	| {
			kind: 'patch';
			fileName: string;
	  }
	| {
			kind: 'paste';
	  }
	| {
			kind: 'compare';
			beforePath: string;
			afterPath: string;
	  };

export interface RemoteReviewIdentity {
	provider: ReviewProvider;
	host: string;
	repository: string;
	number: number;
	baseSHA: string;
	headSHA: string;
	startSHA?: string;
	projectID?: number;
	webURL?: string;
}

export interface RemoteReviewComment {
	id: string;
	author: string;
	body: string;
	createdAt?: string;
	location?: DiffLocation;
}

export interface ReviewCapabilities {
	refresh: boolean;
	publish: boolean;
	apply: boolean;
	expandContext: boolean;
}

export interface ReviewSnapshot {
	id: string;
	title: string;
	description?: string;
	source: ReviewSource;
	diff: string;
	files: DiffFile[];
	capturedAt: string;
	remote?: RemoteReviewIdentity;
	remoteComments: RemoteReviewComment[];
	capabilities: ReviewCapabilities;
	notice?: string;
}

export type ReviewSeverity = 'blocker' | 'issue' | 'nit';
export type ReviewItemState = 'ai' | 'staged' | 'sent';

interface ReviewDelivery {
	kind: 'published' | 'applied' | 'pending';
	at: string;
	operationID: string;
	remoteID?: string;
}

export interface ReviewItem {
	id: string;
	state: ReviewItemState;
	origin: 'manual' | 'ai';
	anchor: DiffAnchor;
	originalAnchor: DiffAnchor;
	body: string;
	severity?: ReviewSeverity;
	category?: string;
	suggestion?: string;
	createdAt: string;
	updatedAt: string;
	outdated?: boolean;
	assistantMessageID?: string;
	findingKey?: string;
	parentSentID?: string;
	delivery?: ReviewDelivery;
}

export interface ReviewEdit {
	anchor: DiffAnchor;
	body: string;
	severity?: ReviewSeverity;
	category?: string;
	suggestion?: string;
}

export type ReviewAIKind = 'full' | 'file' | 'hunk' | 'summary' | 'ask' | 'staged-summary';

export interface ReviewTarget {
	anchor: DiffAnchor;
	itemID?: string;
}

export interface ReviewPassPart {
	passID: string;
	index: number;
	total: number;
}

export interface ReviewAIAnswer {
	id: string;
	executionID: string;
	kind: ReviewAIKind;
	request: string;
	answer: string;
	createdAt: string;
	snapshotID: string;
	target?: ReviewTarget;
	error?: string;
	part?: ReviewPassPart;
}

export type ReviewVerdict = 'comment' | 'approve' | 'request-changes' | 'pending';

export interface ReviewOperation {
	id: string;
	kind: 'publish' | 'apply';
	snapshotID: string;
	itemIDs: string[];
	summary?: string;
	verdict?: ReviewVerdict;
	createdAt: string;
	confirmedItemIDs?: string[];
	dispatchedItemIDs?: string[];
	phase?: 'prepared' | 'dispatching' | 'summary' | 'approval' | 'uncertain';
	summaryConfirmed?: boolean;
	approvalConfirmed?: boolean;
}

export interface ReviewInstruction {
	key: string;
	label: string;
	text: string;
	revision: number;
	digest?: string;
}

export interface ReviewOperationResult {
	operationID: string;
	confirmed: Array<{
		itemID: string;
		remoteID?: string;
		delivery?: ReviewDelivery['kind'];
	}>;
	failures: Array<{
		itemID: string;
		message: string;
	}>;
	uncertain: boolean;
	message?: string;
}

export interface ReviewBoard {
	version: 1;
	snapshot: ReviewSnapshot;
	items: ReviewItem[];
	dismissedFindingKeys: string[];
	projectedMessageIDs: string[];
	summary?: string;
	summarySnapshotID?: string;
	pendingOperation?: ReviewOperation;
	instructions?: ReviewInstruction[];
	reviewSummaryDraft?: string;
}

export function emptyReviewBoard(snapshot: ReviewSnapshot): ReviewBoard {
	return {
		version: 1,
		snapshot,
		items: [],
		dismissedFindingKeys: [],
		projectedMessageIDs: [],
	};
}

export function reviewActionLabel(snapshot: ReviewSnapshot): string {
	if (snapshot.capabilities.publish) {
		return 'Review and Send';
	}

	if (snapshot.capabilities.apply) {
		return 'Review and Apply';
	}

	return 'Review and Export';
}
