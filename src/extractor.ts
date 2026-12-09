import { Feed as ParsedFeed } from '@rowanmanning/feed-parser/lib/feed/base';
import { FeedItem } from '@rowanmanning/feed-parser/lib/feed/item/base';
import { parseFeed } from '@rowanmanning/feed-parser';

import { setTimeout } from 'timers/promises';

import { IFeedConfiguration } from './configuration';


export interface IExtractedFeedData extends IFeedConfiguration {
    feedTitle?: string;
    feedIcon?: string | null;
    feedHomeLink?: string;
};

export type IExtractedItem = {
    feedUrl: string;
    category?: string;
    title: string;
    link: string;
    pubDate: string | null;
    description?: string;
    image?: string | null;
    score?: number;
};

export interface IFeedExtractionResult {
    error?: string;
    feedData?: IExtractedFeedData;
    feedItems?: IExtractedItem[];
}

export interface IExtractionResult {
    fetchedAt: string;
    timeToFetchInMs: number;
    data: IFeedExtractionResult[];
}


const FAVICON_PATHS = ['/favicon.ico', '/favicon.png', '/apple-touch-icon.png'];
const FAVICON_TIMEOUT_IN_MS = 5000;
const MAX_FETCH_ATTEMPTS = 3;
const RETRY_DELAY_IN_MS = 2000;
const MAX_CONCURRENT_REQUESTS = 4;


async function getFeedIcon(feed: ParsedFeed, feedUrl: string): Promise<string | null> {
    // Return the first of the feed's own icon (which can be broken) and conventional favicon locations that serves an image
    const candidates = feed?.image?.url ? [feed.image.url, ...FAVICON_PATHS] : FAVICON_PATHS;
    const errors: string[] = [];
    for (const candidate of candidates) {
        try {
            const faviconUrl = new URL(candidate, feedUrl).href;
            const response = await fetchWithRetries(faviconUrl, FAVICON_TIMEOUT_IN_MS);
            await response.body?.cancel();
            // Some servers answer missing files with an HTML page, hence the content type check
            const contentType = response.headers.get('content-type');
            if (response.ok && contentType?.startsWith('image/')) return faviconUrl;
            errors.push(`'${faviconUrl}' (${response.status}, '${contentType}')`);
        } catch (error) {
            errors.push(`'${candidate}' (${getErrorMessage(error)})`);
        }
    }
    console.warn(`No icon found for feed '${feedUrl}' : ${errors.join(', ')}`);
    return null;
}

function getImageFromRaw(text: any): string | null {
    // try to extract first <img> from text
    const match = /<img[^>]+src=["']?([^"' >]+)["']?/i.exec(String(text));
    if (match && match[1]) return match[1];
    return null;
}

function getImage(item: FeedItem): string | null {
    if (!item) return null;
    if (item.image?.url) return item.image.url;
    if (item.media && item.media.length > 0) {
        const media = item.media[0];
        const FILE_TYPE_REGEX = /\.(gif|jpe?g|tiff?|png|webp|bmp)$/i;
        if (media.image && FILE_TYPE_REGEX.test(media.image)) return media.image;
        if (media.url && FILE_TYPE_REGEX.test(media.url)) return media.url;
    }
    // Last ressort: Try to parse item's description and content
    return getImageFromRaw(item.description)
        || getImageFromRaw(item.content)
        || null;
}

function resolveUrl(url: string | null, itemUrl: string | null, feedUrl: string): string | null {
    if (!url) return null;
    try {
        // Feeds can use relative URLs ('/image.jpg', '//cdn.example.com/image.jpg'), relative to the item's page
        return new URL(url, new URL(itemUrl ?? '', feedUrl)).href;
    } catch {
        return null;
    }
}

export function getErrorMessage(error: unknown): string {
    if (!(error instanceof Error)) return String(error);
    // fetch() only says 'fetch failed', the actual reason (timeout, DNS, TLS…) is in the cause
    return error.cause instanceof Error ? `${error.message} (${error.cause.message})` : error.message;
}

export async function fetchWithRetries(url: string, timeoutInMs?: number): Promise<Response> {
    for (let attempt = 1; ; attempt++) {
        try {
            return await fetch(url, { signal: timeoutInMs ? AbortSignal.timeout(timeoutInMs) : undefined });
        } catch (error) {
            // Network errors are often transient (e.g. a busy server not answering), so retry before giving up
            if (attempt >= MAX_FETCH_ATTEMPTS) throw error;
            console.warn(`Failed to fetch '${url}' (attempt ${attempt}/${MAX_FETCH_ATTEMPTS}), retrying : ${getErrorMessage(error)}`);
            await setTimeout(RETRY_DELAY_IN_MS);
        }
    }
}

export async function forEachConcurrently<T>(values: T[], callback: (value: T) => Promise<void>): Promise<void> {
    const queue = [...values];
    await Promise.all(Array.from({ length: MAX_CONCURRENT_REQUESTS }, async () => {
        while (queue.length) await callback(queue.shift()!);
    }));
}


export async function extractFeed(feed: IFeedConfiguration): Promise<IFeedExtractionResult> {
    try {
        const response = await fetchWithRetries(feed.url);
        const parsedFeed: ParsedFeed = parseFeed(await response.text());
        const feedData: IExtractedFeedData = {
            ...feed,
            feedTitle: parsedFeed.title ?? '',
            feedIcon: await getFeedIcon(parsedFeed, feed.url) ?? '',
            feedHomeLink: parsedFeed.url ?? feed.url ?? ''
        }
        const feedItems: IExtractedItem[] = (parsedFeed.items).map((item: FeedItem) => {
            return {
                feedUrl: feed.url,
                title: item.title ?? '',
                link: item.url ?? '',
                description: item.description ?? item.content ?? '',
                image: resolveUrl(getImage(item), item.url, feed.url),
                pubDate: item.published ? new Date(item.published).toISOString() : item.updated ? new Date(item.updated).toISOString() : null
            };
        });
        return { feedData, feedItems };
    } catch (error) {
        return { feedData: { ...feed }, error: getErrorMessage(error) };
    }
}

export async function extract(feeds: IFeedConfiguration[]): Promise<IExtractionResult> {
    const data: IFeedExtractionResult[] = [];
    const fetchedAt = new Date().toISOString();
    const startTime = Date.now(); // Time how long it takes to extract all feeds
    await forEachConcurrently(feeds, async feed => {
        console.log(`Extracting feed '${feed.name}...'`);
        const { error, feedData, feedItems } = await extractFeed(feed);
        if (error || feedItems === undefined) {
            data.push({ feedData, error: `Failed to fetch feed '${feed.name}' (${feed.url}) : ${error || 'Unknown error'}` });
            console.warn(`Failed to fetch feed '${feed.name}' (${feed.url}) : ${error}`);
        } else if (feedItems) {
            data.push({ feedData, feedItems });
            console.log(`Extracted ${feedItems.length} items from feed '${feed.name}'`);
        }
    });
    const endTime = Date.now();
    const timeToFetchInMs = endTime - startTime;
    return { data, fetchedAt, timeToFetchInMs };
}