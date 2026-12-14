import type { Services } from '../services';

/** For feature tests that only touch some services; others throw if used. */
export function partialServices(s: Partial<Services>): Services {
  return new Proxy(s, {
    get(target, prop: string) {
      if (prop in target) return target[prop as keyof Services];
      throw new Error(`test did not provide services.${prop}`);
    },
  }) as Services;
}
