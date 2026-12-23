import { DarkTheme, DefaultTheme, Stack, ThemeProvider as NavigationThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';

import { ChatProvider } from '@/features/chat/ChatProvider';
import { DesktopApp, useChosenScheme, useIsDesktop } from '@/features/desktop/DesktopApp';
import { PracticeProvider } from '@/features/practice/PracticeProvider';
import { SignInGate } from '@/features/signin/SignInGate';
import { WorkspaceProvider } from '@/features/workspace/WorkspaceProvider';
import { ThemeProvider, useTheme } from '@/theme/ThemeProvider';
import { FONT_FAMILY } from '@/theme/typography';

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={styles.root}>
      <KeyboardProvider>
        <ThemeProvider chosen={useChosenScheme()}>
          <SignInGate>
            <ChatProvider>
              <PracticeProvider>
                <WorkspaceProvider>
                  <Screens />
                </WorkspaceProvider>
              </PracticeProvider>
            </ChatProvider>
          </SignInGate>
        </ThemeProvider>
      </KeyboardProvider>
    </GestureHandlerRootView>
  );
}

/** A wide browser window gets the desktop workspace; everything else keeps the phone's screens. */
function Screens() {
  return useIsDesktop() ? <DesktopApp /> : <ThemedStack />;
}

function ThemedStack() {
  const { colors, scheme } = useTheme();
  const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
  const navigationTheme = {
    ...base,
    colors: {
      ...base.colors,
      primary: colors.primary,
      background: colors.screen,
      card: colors.screen,
      text: colors.foreground,
      border: colors.border,
    },
  };
  return (
    <NavigationThemeProvider value={navigationTheme}>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.screen },
          headerShadowVisible: false,
          headerTintColor: colors.foreground,
          headerTitleStyle: { color: colors.foreground, fontFamily: FONT_FAMILY, fontWeight: '600' },
          headerBackButtonDisplayMode: 'minimal',
          headerTitleAlign: 'center',
          contentStyle: { backgroundColor: colors.screen },
        }}
      >
        <Stack.Screen name="index" options={{ title: 'ChessBrain' }} />
        <Stack.Screen name="sets" options={{ title: 'Puzzle sets' }} />
      </Stack>
    </NavigationThemeProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
