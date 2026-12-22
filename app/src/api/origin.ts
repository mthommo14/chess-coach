import Constants from 'expo-constants';
import { TurboModuleRegistry, type TurboModule } from 'react-native';

interface SourceCodeSpec extends TurboModule {
  readonly getConstants: () => { scriptURL: string };
}

let cached: string | undefined;

/**
 * The origin of the dev server this bundle was loaded from, such as `http://192.168.1.20:8081`
 * on the LAN or `https://abc-anonymous-8081.exp.direct` through a tunnel. The API lives under
 * `/api` on that same server, which proxies it to the backend, so no IP address is hard-coded.
 */
export function apiOrigin(): string {
  if (cached !== undefined) return cached;
  cached = fromScriptUrl() ?? fromHostUri() ?? 'http://localhost:8081';
  return cached;
}

function fromScriptUrl(): string | null {
  // React Native reads the dev server the same way (Libraries/Core/Devtools/getDevServer.js).
  const scriptUrl = TurboModuleRegistry.get<SourceCodeSpec>('SourceCode')?.getConstants().scriptURL;
  const match = typeof scriptUrl === 'string' ? scriptUrl.match(/^(https?:\/\/[^/]+)/) : null;
  return match?.[1] ?? null;
}

function fromHostUri(): string | null {
  const hostUri = Constants.expoConfig?.hostUri;
  return hostUri ? `http://${hostUri}` : null;
}
