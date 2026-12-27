import type { CacheControl, CacheControlKind, CacheControlTTL } from '@/appsdk/spec/models/inference';
import type { ModelRequestCacheControl } from '@/appsdk/spec/models/model';
import { CACHE_CONTROL_KIND_LABELS, CACHE_CONTROL_TTL_LABELS } from '@/appsdk/spec/models/inference_labels';

export const CACHE_CONTROL_TTL_PROVIDER_DEFAULT = '__provider_default__' as const;

export type CacheControlTTLSelection = CacheControlTTL | typeof CACHE_CONTROL_TTL_PROVIDER_DEFAULT;

export function resolveSupportedCacheControlKinds(
	supportedKinds: CacheControlKind[] | undefined,
	existing?: ModelRequestCacheControl
): CacheControlKind[] {
	const next =
		supportedKinds && supportedKinds.length > 0 ? [...supportedKinds] : existing?.kind ? [existing.kind] : [];
	return [...new Set(next)];
}

export function resolveSupportedCacheControlTTLs(
	supportedTTLs: CacheControlTTL[] | undefined,
	existing?: ModelRequestCacheControl
): CacheControlTTL[] {
	const next = supportedTTLs && supportedTTLs.length > 0 ? [...supportedTTLs] : existing?.ttl ? [existing.ttl] : [];
	return [...new Set(next)];
}

export function getInitialCacheControlKind(
	existing: ModelRequestCacheControl | undefined,
	supportedKinds: CacheControlKind[]
): CacheControlKind | '' {
	if (existing?.kind && supportedKinds.includes(existing.kind)) {
		return existing.kind;
	}
	return supportedKinds[0] ?? '';
}

export function getInitialCacheControlTTLSelection(
	existing: ModelRequestCacheControl | undefined,
	supportedTTLs: CacheControlTTL[]
): CacheControlTTLSelection {
	if (existing?.ttl && supportedTTLs.includes(existing.ttl)) {
		return existing.ttl;
	}
	return CACHE_CONTROL_TTL_PROVIDER_DEFAULT;
}

export function buildCacheControlFromForm(args: {
	enabled: boolean;
	kind: CacheControlKind | '';
	supportedKinds: CacheControlKind[];
	ttlSelection: CacheControlTTLSelection;
	key: string;
	supportsTTL: boolean;
	supportsKey: boolean;
}): CacheControl | undefined {
	if (!args.enabled) {
		return undefined;
	}

	const kind = args.kind || args.supportedKinds[0];
	if (!kind) {
		return undefined;
	}

	const trimmedKey = args.key.trim();

	return {
		kind,
		...(args.supportsTTL && args.ttlSelection !== CACHE_CONTROL_TTL_PROVIDER_DEFAULT ? { ttl: args.ttlSelection } : {}),
		...(args.supportsKey && trimmedKey ? { key: trimmedKey } : {}),
	};
}

export function buildCacheControlKindDropdownItems(
	supportedKinds: CacheControlKind[]
): Record<CacheControlKind, { isEnabled: boolean; displayName: string }> {
	return Object.fromEntries(
		supportedKinds.map(kind => [
			kind,
			{
				isEnabled: true,
				displayName: CACHE_CONTROL_KIND_LABELS[kind] ?? kind,
			},
		])
	) as Record<CacheControlKind, { isEnabled: boolean; displayName: string }>;
}

export function buildCacheControlTTLDropdownItems(
	supportedTTLs: CacheControlTTL[]
): Record<CacheControlTTLSelection, { isEnabled: boolean; displayName: string }> {
	return {
		[CACHE_CONTROL_TTL_PROVIDER_DEFAULT]: {
			isEnabled: true,
			displayName: 'Provider default',
		},
		...Object.fromEntries(
			supportedTTLs.map(ttl => [
				ttl,
				{
					isEnabled: true,
					displayName: CACHE_CONTROL_TTL_LABELS[ttl] ?? ttl,
				},
			])
		),
	} as Record<CacheControlTTLSelection, { isEnabled: boolean; displayName: string }>;
}
