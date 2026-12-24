// The browser's page asks for a few things before the app has loaded (early.web.ts). The phone app has no such page.
export const takeEarly = (_path: string): Promise<Response> | null => null;
export const dropEarly = () => undefined;
