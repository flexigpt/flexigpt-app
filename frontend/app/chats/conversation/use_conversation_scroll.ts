import type { RefObject } from 'react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

const SCROLL_AT_TOP_THRESHOLD = 8;
const SCROLL_AT_BOTTOM_THRESHOLD = 24;
const SCROLL_LEAVE_TOP_THRESHOLD = 24;
const SCROLL_LEAVE_BOTTOM_THRESHOLD = 64;
const SCROLL_AUTO_FOLLOW_THRESHOLD = 96;
const MESSAGE_SCROLL_POSITION_TOLERANCE = 1;
const MESSAGE_POSITION_REFRESH_DELAY_MS = 160;

function getDistanceFromBottom(el: HTMLElement): number {
	return Math.max(0, el.scrollHeight - el.clientHeight - el.scrollTop);
}

function isElementAtBottom(el: HTMLElement): boolean {
	return getDistanceFromBottom(el) <= SCROLL_AT_BOTTOM_THRESHOLD;
}

function shouldElementAutoFollow(el: HTMLElement): boolean {
	return getDistanceFromBottom(el) <= SCROLL_AUTO_FOLLOW_THRESHOLD;
}

function isElementAtTop(el: HTMLElement): boolean {
	return el.scrollTop <= SCROLL_AT_TOP_THRESHOLD;
}

function getMessageScrollTop(el: HTMLElement, message: HTMLElement): number {
	const scrollerContentTop = el.getBoundingClientRect().top + el.clientTop;
	const messageTop = el.scrollTop + message.getBoundingClientRect().top - scrollerContentTop;

	return Math.max(0, messageTop);
}

function findFirstMessageIndexAfter(messageTops: number[], threshold: number): number {
	let low = 0;
	let high = messageTops.length;

	while (low < high) {
		const middle = low + Math.floor((high - low) / 2);
		if (messageTops[middle] <= threshold) {
			low = middle + 1;
		} else {
			high = middle;
		}
	}

	return low < messageTops.length ? low : -1;
}

function getCurrentMessageIndex(el: HTMLElement, messageTops: number[]): number {
	if (messageTops.length === 0) {
		return -1;
	}

	const currentTop = el.scrollTop;
	const nextIndex = findFirstMessageIndexAfter(messageTops, currentTop + MESSAGE_SCROLL_POSITION_TOLERANCE);

	if (nextIndex < 0) {
		return messageTops.length - 1;
	}

	return Math.max(0, nextIndex - 1);
}

function getPreviousMessageIndex(el: HTMLElement, messageTops: number[]): number {
	if (messageTops.length === 0) {
		return -1;
	}
	if (isElementAtTop(el)) {
		return -1;
	}

	const currentIndex = getCurrentMessageIndex(el, messageTops);
	return currentIndex > 0 ? currentIndex - 1 : -1;
}

function getNextMessageIndex(el: HTMLElement, messageTops: number[]): number {
	if (messageTops.length === 0 || isElementAtBottom(el)) {
		return -1;
	}

	// At absolute scroll top, the first message can be offset by the
	// scroller's padding. Treat that first message as the current anchor
	// so Down moves to the second message rather than re-targeting the first.
	const currentTop = isElementAtTop(el) ? (messageTops[0] ?? el.scrollTop) : el.scrollTop;

	return findFirstMessageIndexAfter(messageTops, currentTop + MESSAGE_SCROLL_POSITION_TOLERANCE);
}

function scrollMessageAtIndex(el: HTMLElement, messageTops: number[], index: number): boolean {
	const targetTop = messageTops[index];
	if (targetTop === undefined) {
		return false;
	}

	const maxScrollTop = Math.max(0, el.scrollHeight - el.clientHeight);

	el.scrollTo({
		top: Math.min(maxScrollTop, targetTop),
		behavior: 'auto',
	});
	return true;
}

function getMessageJumpAvailability(el: HTMLElement | null, messageTops: number[]) {
	if (!el || messageTops.length <= 1) {
		return { canJumpToPreviousMessage: false, canJumpToNextMessage: false };
	}

	return {
		canJumpToPreviousMessage: getPreviousMessageIndex(el, messageTops) >= 0,
		canJumpToNextMessage: getNextMessageIndex(el, messageTops) >= 0,
	};
}

interface ScrollIndicatorState {
	isAtBottom: boolean;
	isAtTop: boolean;
	canJumpToPreviousMessage: boolean;
	canJumpToNextMessage: boolean;
}

const INITIAL_SCROLL_INDICATOR_STATE: ScrollIndicatorState = {
	isAtBottom: true,
	isAtTop: true,
	canJumpToPreviousMessage: false,
	canJumpToNextMessage: false,
};

interface UseScrollRestoreArgs {
	selectedTabId: string;
	selectedTabIdRef: RefObject<string>;
	activeTabIsHydrating: boolean;
	messageCount: number;
	initialScrollTopByTab?: Record<string, number>;
}

export function useScrollRestore({
	selectedTabId,
	selectedTabIdRef,
	activeTabIsHydrating,
	messageCount,
	initialScrollTopByTab,
}: UseScrollRestoreArgs) {
	const [scrollIndicatorState, setScrollIndicatorState] =
		useState<ScrollIndicatorState>(INITIAL_SCROLL_INDICATOR_STATE);
	const { isAtBottom, isAtTop, canJumpToPreviousMessage, canJumpToNextMessage } = scrollIndicatorState;
	const scrollIndicatorStateRef = useRef<ScrollIndicatorState>(INITIAL_SCROLL_INDICATOR_STATE);

	const scrollContainerRef = useRef<HTMLDivElement | null>(null);
	const scrollContentRef = useRef<HTMLDivElement | null>(null);
	const scrollFooterRef = useRef<HTMLDivElement | null>(null);
	const messageScrollTopsRef = useRef<number[]>([]);
	const messagePositionsDirtyRef = useRef(true);
	const messagePositionRefreshTimerRef = useRef<number | null>(null);

	const [initialPositions] = useState(() => {
		const positions = new Map<string, number>();
		for (const [tabId, top] of Object.entries(initialScrollTopByTab ?? {})) {
			if (Number.isFinite(top)) {
				positions.set(tabId, Math.max(0, top));
			}
		}
		return positions;
	});
	const scrollTopByTabRef = useRef(initialPositions);
	const autoFollowByTabRef = useRef(new Map<string, boolean>());
	const shouldAutoFollowRef = useRef(true);
	const selectedTabGenerationRef = useRef(0);

	const activeTabIsHydratingRef = useRef(activeTabIsHydrating);

	const refreshMessageElementCache = useCallback(() => {
		const contentEl = scrollContentRef.current;
		const scrollerEl = scrollContainerRef.current;
		if (!contentEl || !scrollerEl) {
			messageScrollTopsRef.current = [];
			messagePositionsDirtyRef.current = false;
			return;
		}

		const nextTops: number[] = [];
		for (const child of contentEl.children) {
			if (child instanceof HTMLElement && child.dataset.chatMessageIndex !== undefined) {
				nextTops.push(getMessageScrollTop(scrollerEl, child));
			}
		}

		messageScrollTopsRef.current = nextTops;
		messagePositionsDirtyRef.current = false;
	}, []);

	useLayoutEffect(() => {
		activeTabIsHydratingRef.current = activeTabIsHydrating;
	}, [activeTabIsHydrating]);

	const scrollStateRafRef = useRef<number | null>(null);
	const scrollLayoutChangePendingRef = useRef(false);
	const scrollEdgesInitializedRef = useRef(false);

	useLayoutEffect(() => {
		selectedTabGenerationRef.current += 1;
		shouldAutoFollowRef.current = autoFollowByTabRef.current.get(selectedTabId) ?? false;
		scrollEdgesInitializedRef.current = false;
		scrollLayoutChangePendingRef.current = false;
		messagePositionsDirtyRef.current = true;
		messageScrollTopsRef.current = [];

		if (scrollStateRafRef.current !== null) {
			window.cancelAnimationFrame(scrollStateRafRef.current);
			scrollStateRafRef.current = null;
		}
	}, [selectedTabId]);

	const persistScrollPosition = useCallback((tabId: string, el: HTMLElement) => {
		scrollTopByTabRef.current.set(tabId, el.scrollTop);
	}, []);

	const setAutoFollowForTab = useCallback((tabId: string, value: boolean) => {
		shouldAutoFollowRef.current = value;
		if (tabId) {
			autoFollowByTabRef.current.set(tabId, value);
		}
	}, []);

	const updateAutoFollowFromPosition = useCallback(
		(el: HTMLElement, tabId: string) => {
			setAutoFollowForTab(tabId, shouldElementAutoFollow(el));
		},
		[setAutoFollowForTab]
	);

	const setScrollIndicatorStateIfChanged = useCallback((next: ScrollIndicatorState) => {
		const prev = scrollIndicatorStateRef.current;
		if (
			prev.isAtBottom === next.isAtBottom &&
			prev.isAtTop === next.isAtTop &&
			prev.canJumpToPreviousMessage === next.canJumpToPreviousMessage &&
			prev.canJumpToNextMessage === next.canJumpToNextMessage
		) {
			return;
		}

		scrollIndicatorStateRef.current = next;
		setScrollIndicatorState(next);
	}, []);

	const updateScrollStateNow = useCallback(
		(el: HTMLElement | null) => {
			if (!el) {
				shouldAutoFollowRef.current = true;
				scrollEdgesInitializedRef.current = false;
				scrollLayoutChangePendingRef.current = false;
				setScrollIndicatorStateIfChanged(INITIAL_SCROLL_INDICATOR_STATE);
				return;
			}

			const maxScrollTop = Math.max(0, el.scrollHeight - el.clientHeight);
			if (scrollLayoutChangePendingRef.current) {
				scrollLayoutChangePendingRef.current = false;
				if (!activeTabIsHydratingRef.current && shouldAutoFollowRef.current) {
					// Finish a pending layout-driven pin before publishing indicators.
					el.scrollTop = maxScrollTop;
					const tabId = selectedTabIdRef.current;
					if (tabId) {
						persistScrollPosition(tabId, el);
					}
				}
			}

			const previous = scrollIndicatorStateRef.current;
			const scrollTop = Math.max(0, Math.min(maxScrollTop, el.scrollTop));
			const topThreshold =
				scrollEdgesInitializedRef.current && previous.isAtTop ? SCROLL_LEAVE_TOP_THRESHOLD : SCROLL_AT_TOP_THRESHOLD;
			const bottomThreshold =
				scrollEdgesInitializedRef.current && previous.isAtBottom
					? SCROLL_LEAVE_BOTTOM_THRESHOLD
					: SCROLL_AT_BOTTOM_THRESHOLD;
			const nextAtTop = scrollTop <= topThreshold;
			const nextAtBottom = maxScrollTop - scrollTop <= bottomThreshold;
			scrollEdgesInitializedRef.current = true;

			// A content resize can occur for every streamed token. Rebuilding
			// every message position here forces layout for the full history.
			// The exact cache refresh is deferred, and direct navigation still
			// refreshes synchronously before it selects a target.
			const jumpState = messagePositionsDirtyRef.current
				? {
						canJumpToPreviousMessage: messageScrollTopsRef.current.length > 1,
						canJumpToNextMessage: messageScrollTopsRef.current.length > 1,
					}
				: getMessageJumpAvailability(el, messageScrollTopsRef.current);

			setScrollIndicatorStateIfChanged({
				isAtBottom: nextAtBottom,
				isAtTop: nextAtTop,
				canJumpToPreviousMessage: !nextAtTop && jumpState.canJumpToPreviousMessage,
				canJumpToNextMessage: !nextAtBottom && jumpState.canJumpToNextMessage,
			});
		},

		[persistScrollPosition, selectedTabIdRef, setScrollIndicatorStateIfChanged]
	);

	const scheduleScrollStateUpdate = useCallback(() => {
		if (scrollStateRafRef.current !== null) {
			return;
		}

		scrollStateRafRef.current = window.requestAnimationFrame(() => {
			scrollStateRafRef.current = null;
			updateScrollStateNow(scrollContainerRef.current);
		});
	}, [updateScrollStateNow]);

	const scheduleMessagePositionRefresh = useCallback(() => {
		if (messagePositionRefreshTimerRef.current !== null) {
			window.clearTimeout(messagePositionRefreshTimerRef.current);
		}

		messagePositionRefreshTimerRef.current = window.setTimeout(() => {
			messagePositionRefreshTimerRef.current = null;
			if (!messagePositionsDirtyRef.current) {
				return;
			}

			refreshMessageElementCache();
			scheduleScrollStateUpdate();
		}, MESSAGE_POSITION_REFRESH_DELAY_MS);
	}, [refreshMessageElementCache, scheduleScrollStateUpdate]);

	useEffect(() => {
		return () => {
			if (scrollStateRafRef.current !== null) {
				window.cancelAnimationFrame(scrollStateRafRef.current);
				scrollStateRafRef.current = null;
			}
			if (messagePositionRefreshTimerRef.current !== null) {
				window.clearTimeout(messagePositionRefreshTimerRef.current);
				messagePositionRefreshTimerRef.current = null;
			}
		};
	}, []);

	const setScrollContainerRef = useCallback(
		(el: HTMLDivElement | null) => {
			scrollContainerRef.current = el;
			messagePositionsDirtyRef.current = true;
			messageScrollTopsRef.current = [];
			if (el) {
				scheduleMessagePositionRefresh();
			}
			scheduleScrollStateUpdate();
		},
		[scheduleMessagePositionRefresh, scheduleScrollStateUpdate]
	);

	const setScrollContentRef = useCallback(
		(el: HTMLDivElement | null) => {
			scrollContentRef.current = el;
			messagePositionsDirtyRef.current = true;
			messageScrollTopsRef.current = [];
			if (el) {
				scheduleMessagePositionRefresh();
			}
		},
		[scheduleMessagePositionRefresh]
	);

	const setScrollFooterRef = useCallback((el: HTMLDivElement | null) => {
		scrollFooterRef.current = el;
	}, []);

	useEffect(() => {
		const root = scrollContainerRef.current;
		const footer = scrollFooterRef.current;
		if (!root || !footer || typeof IntersectionObserver === 'undefined') {
			return;
		}

		const observer = new IntersectionObserver(
			entries => {
				if (!entries.some(entry => entry.isIntersecting)) {
					return;
				}

				// Intersection may enable following when the user returns to
				// the footer. It deliberately does not disable following:
				// content growth can temporarily move the footer out of view
				// before ResizeObserver performs the pinned scroll.
				const tabId = selectedTabIdRef.current;
				setAutoFollowForTab(tabId, true);
				scheduleScrollStateUpdate();
			},
			{
				root,
				rootMargin: `0px 0px ${SCROLL_AUTO_FOLLOW_THRESHOLD}px 0px`,
				threshold: 0,
			}
		);

		observer.observe(footer);
		return () => {
			observer.disconnect();
		};
	}, [messageCount, scheduleScrollStateUpdate, selectedTabId, selectedTabIdRef, setAutoFollowForTab]);

	const handleScroll = useCallback(() => {
		const el = scrollContainerRef.current;
		const tabId = selectedTabIdRef.current;
		if (!el || !tabId) {
			return;
		}

		updateAutoFollowFromPosition(el, tabId);
		persistScrollPosition(tabId, el);
		scheduleScrollStateUpdate();
	}, [persistScrollPosition, scheduleScrollStateUpdate, selectedTabIdRef, updateAutoFollowFromPosition]);

	const scrollElementToBottom = useCallback(
		(el: HTMLElement | null, tabId = selectedTabIdRef.current) => {
			if (!el) {
				return;
			}
			const nextTop = Math.max(0, el.scrollHeight - el.clientHeight);
			setAutoFollowForTab(tabId, true);

			if (Math.abs(el.scrollTop - nextTop) > 1) {
				el.scrollTop = nextTop;
			}
		},
		[selectedTabIdRef, setAutoFollowForTab]
	);

	const previousRenderRef = useRef({
		selectedTabId: '',
		activeTabIsHydrating: true,
		messageCount: 0,
	});

	useLayoutEffect(() => {
		messagePositionsDirtyRef.current = true;

		const el = scrollContainerRef.current;
		const previous = previousRenderRef.current;

		const selectedChanged = previous.selectedTabId !== selectedTabId;
		const justFinishedHydrating =
			previous.selectedTabId === selectedTabId && previous.activeTabIsHydrating && !activeTabIsHydrating;
		const messageCountIncreased = previous.selectedTabId === selectedTabId && messageCount > previous.messageCount;

		if (el && selectedTabId && !activeTabIsHydrating && (selectedChanged || justFinishedHydrating)) {
			if (autoFollowByTabRef.current.get(selectedTabId) === true) {
				scrollElementToBottom(el, selectedTabId);
			} else {
				const nextTop = scrollTopByTabRef.current.get(selectedTabId) ?? 0;
				el.scrollTop = nextTop;
				updateAutoFollowFromPosition(el, selectedTabId);
			}
			persistScrollPosition(selectedTabId, el);
			scheduleScrollStateUpdate();
		} else if (el && selectedTabId && !activeTabIsHydrating && messageCountIncreased && shouldAutoFollowRef.current) {
			scrollElementToBottom(el, selectedTabId);
			persistScrollPosition(selectedTabId, el);
			scheduleScrollStateUpdate();
		} else if (el) {
			scheduleScrollStateUpdate();
		}

		previousRenderRef.current = {
			selectedTabId,
			activeTabIsHydrating,
			messageCount,
		};
	}, [
		activeTabIsHydrating,
		messageCount,
		persistScrollPosition,
		scheduleScrollStateUpdate,
		scrollElementToBottom,
		selectedTabId,
		updateAutoFollowFromPosition,
	]);

	useEffect(() => {
		// oxlint-disable-next-line react-you-might-not-need-an-effect/no-derived-state
		scheduleMessagePositionRefresh();
	}, [messageCount, scheduleMessagePositionRefresh, selectedTabId]);

	useEffect(() => {
		const contentEl = scrollContentRef.current;
		const scrollerEl = scrollContainerRef.current;
		if (!contentEl || !scrollerEl || typeof ResizeObserver === 'undefined') {
			return;
		}

		const observer = new ResizeObserver(() => {
			messagePositionsDirtyRef.current = true;
			scrollLayoutChangePendingRef.current = true;
			scheduleScrollStateUpdate();
			scheduleMessagePositionRefresh();
		});
		observer.observe(contentEl);
		observer.observe(scrollerEl);
		return () => {
			observer.disconnect();
		};
	}, [scheduleMessagePositionRefresh, scheduleScrollStateUpdate]);

	const scrollTabToBottomSoon = useCallback(
		(tabId: string) => {
			const expectedTabGeneration = selectedTabGenerationRef.current;

			requestAnimationFrame(() => {
				requestAnimationFrame(() => {
					if (selectedTabIdRef.current !== tabId || selectedTabGenerationRef.current !== expectedTabGeneration) {
						return;
					}

					const el = scrollContainerRef.current;
					if (!el) {
						return;
					}

					scrollElementToBottom(el, tabId);
					persistScrollPosition(tabId, el);
					updateScrollStateNow(el);
				});
			});
		},
		[persistScrollPosition, scrollElementToBottom, selectedTabIdRef, updateScrollStateNow]
	);

	const scrollActiveToTop = useCallback(() => {
		const el = scrollContainerRef.current;
		const tabId = selectedTabIdRef.current;
		if (!el || !tabId) {
			return;
		}

		el.scrollTo({ top: 0, behavior: 'auto' });
		updateAutoFollowFromPosition(el, tabId);
		persistScrollPosition(tabId, el);
		updateScrollStateNow(el);
	}, [persistScrollPosition, selectedTabIdRef, updateAutoFollowFromPosition, updateScrollStateNow]);

	const scrollActiveToBottom = useCallback(() => {
		const lastIndex = messageCount - 1;
		if (lastIndex < 0) {
			return;
		}

		const el = scrollContainerRef.current;
		const tabId = selectedTabIdRef.current;
		if (!el || !tabId) {
			return;
		}

		scrollElementToBottom(el, tabId);
		persistScrollPosition(tabId, el);
		updateScrollStateNow(el);
	}, [messageCount, persistScrollPosition, scrollElementToBottom, selectedTabIdRef, updateScrollStateNow]);

	const scrollActiveToPreviousMessage = useCallback(() => {
		const el = scrollContainerRef.current;
		const tabId = selectedTabIdRef.current;
		if (!el || !tabId) {
			return;
		}

		if (messagePositionsDirtyRef.current) {
			refreshMessageElementCache();
		}

		const messageTops = messageScrollTopsRef.current;
		const previousIndex = getPreviousMessageIndex(el, messageTops);
		if (previousIndex < 0) {
			return;
		}

		if (scrollMessageAtIndex(el, messageTops, previousIndex)) {
			updateAutoFollowFromPosition(el, tabId);
			persistScrollPosition(tabId, el);
			updateScrollStateNow(el);
		}
	}, [
		persistScrollPosition,
		refreshMessageElementCache,
		selectedTabIdRef,
		updateAutoFollowFromPosition,
		updateScrollStateNow,
	]);

	const scrollActiveToNextMessage = useCallback(() => {
		const el = scrollContainerRef.current;
		const tabId = selectedTabIdRef.current;
		if (!el || !tabId) {
			return;
		}

		if (messagePositionsDirtyRef.current) {
			refreshMessageElementCache();
		}

		const messageTops = messageScrollTopsRef.current;
		const nextIndex = getNextMessageIndex(el, messageTops);
		if (nextIndex < 0) {
			return;
		}

		if (scrollMessageAtIndex(el, messageTops, nextIndex)) {
			updateAutoFollowFromPosition(el, tabId);
			persistScrollPosition(tabId, el);
			updateScrollStateNow(el);
		}
	}, [
		persistScrollPosition,
		refreshMessageElementCache,
		selectedTabIdRef,
		updateAutoFollowFromPosition,
		updateScrollStateNow,
	]);

	const scrollActivePageBy = useCallback(
		(direction: 1 | -1) => {
			const el = scrollContainerRef.current;
			const tabId = selectedTabIdRef.current;
			if (!el || !tabId) {
				return;
			}

			const delta = Math.max(120, el.clientHeight * 0.85) * direction;
			el.scrollTo({
				top: Math.max(0, Math.min(el.scrollHeight - el.clientHeight, el.scrollTop + delta)),
				behavior: 'auto',
			});
			updateAutoFollowFromPosition(el, tabId);
			persistScrollPosition(tabId, el);
			updateScrollStateNow(el);
		},
		[persistScrollPosition, selectedTabIdRef, updateAutoFollowFromPosition, updateScrollStateNow]
	);

	const resetScrollToTop = useCallback(
		(tabId: string) => {
			scrollTopByTabRef.current.set(tabId, 0);
			autoFollowByTabRef.current.set(tabId, false);

			if (selectedTabIdRef.current !== tabId) {
				return;
			}
			const el = scrollContainerRef.current;
			if (!el) {
				return;
			}

			el.scrollTo({ top: 0, behavior: 'auto' });
			updateAutoFollowFromPosition(el, tabId);
			persistScrollPosition(tabId, el);
			updateScrollStateNow(el);
		},
		[persistScrollPosition, selectedTabIdRef, updateAutoFollowFromPosition, updateScrollStateNow]
	);

	const setScrollTopForTab = useCallback((tabId: string, top: number) => {
		scrollTopByTabRef.current.set(tabId, top);
	}, []);

	const getScrollTopByTabSnapshot = useCallback(() => {
		const obj: Record<string, number> = {};
		for (const [key, value] of scrollTopByTabRef.current.entries()) {
			obj[key] = value;
		}
		return obj;
	}, []);

	const disposeScrollRuntime = useCallback((tabId: string) => {
		scrollTopByTabRef.current.delete(tabId);
		autoFollowByTabRef.current.delete(tabId);
	}, []);

	return {
		setScrollContainerRef,
		setScrollContentRef,
		setScrollFooterRef,
		handleScroll,
		isAtBottom,
		isAtTop,
		canJumpToPreviousMessage,
		canJumpToNextMessage,
		scrollActiveToTop,
		scrollActiveToBottom,
		scrollActiveToPreviousMessage,
		scrollActiveToNextMessage,
		scrollActivePageBy,
		scrollTabToBottomSoon,
		setScrollTopForTab,
		resetScrollToTop,
		getScrollTopByTabSnapshot,
		disposeScrollRuntime,
	};
}
