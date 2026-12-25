/** React Native's own `fetch` gives an answer only when it is whole. Expo's hands it over as it comes. */
export { fetch as streamingFetch } from 'expo/fetch';
