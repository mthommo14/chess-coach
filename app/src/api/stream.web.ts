/** A browser hands an answer over as it comes by itself. */
export const streamingFetch = (url: string, init: RequestInit): Promise<Response> => window.fetch(url, init);
