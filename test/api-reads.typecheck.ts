// Checked by `bun run typecheck`, never run: each @ts-expect-error fails tsc as "unused" the day a
// GET lets its caller pick the type of the answer (JAR-058). The first two are the controls.
import { apiGet } from '../src/lib/api.js';
import { request } from '../src/lib/api/request.js';
import { readUnchecked } from '../src/lib/api/unchecked-answers.js';
import type { SavingsGoal, TagsResponse } from '../src/types/index.js';

export const read = (): Promise<unknown> => request('GET', '/v1/x');
export const write = (): Promise<TagsResponse> => request<TagsResponse>('POST', '/v1/x', {});

// @ts-expect-error the answer is unknown, so the type cannot be named.
export const named = () => request<TagsResponse>('GET', '/v1/x');
// @ts-expect-error nor inferred from where it goes.
export const inferred = (): Promise<TagsResponse> => request('GET', '/v1/x');

const GET = 'GET';
// @ts-expect-error the method in a constant.
export const constant = () => request<TagsResponse>(GET, '/v1/x');
// @ts-expect-error the method in a template.
export const template = () => request<TagsResponse>(`GET`, '/v1/x');
// @ts-expect-error a method that may be GET.
export const either = (method: 'GET' | 'POST') => request<TagsResponse>(method, '/v1/x');

// JAR-062: the exemption was by function name, so a function of another file named like a listed one passed.
export async function fetchTags(): Promise<TagsResponse> {
  // @ts-expect-error same name, another owner.
  return request<TagsResponse>('GET', '/v1/x');
}

// @ts-expect-error apiGet takes no type either.
export const wrapped = () => apiGet<TagsResponse>('/v1/x');

export const listed: () => Promise<SavingsGoal[]> = () => readUnchecked('/v1/metas/economia');
// @ts-expect-error the endpoint gives the type: another one is refused.
export const mistyped: () => Promise<TagsResponse> = () => readUnchecked('/v1/metas/economia');
// @ts-expect-error an endpoint out of the list has no unchecked type.
export const unlisted = () => readUnchecked('/v1/x');
