import type { BrowserContext, Page } from 'playwright';
import type { SiteUrl } from './meu-dinheiro-host.js';

/** A Playwright page that opens only an address of src/lib/meu-dinheiro-host.ts (#492). */
type SitePage = Omit<Page, 'goto'> & {
  goto(url: SiteUrl, options?: Parameters<Page['goto']>[1]): ReturnType<Page['goto']>;
};

/** The browser context of a login or a session read: its pages and its cookie reads take only the owner's address. */
export type SiteContext = Omit<BrowserContext, 'newPage' | 'pages' | 'cookies'> & {
  newPage(): Promise<SitePage>;
  pages(): SitePage[];
  cookies(url: SiteUrl): ReturnType<BrowserContext['cookies']>;
};
