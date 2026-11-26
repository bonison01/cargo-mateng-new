// /home/claude/cargoflow/src/lib/logo.ts
// Logo sizes in pixels (height) for each place. The logo is never cropped; its width follows its own shape.
// Business Settings → Company → Logo has a size slider that scales all of these together.
export const LOGO_HEIGHT = {
  signIn: 44,           // sign-in page, computer
  signInPhone: 36,      // sign-in page, phone
  sidebar: 36,          // green menu, opened
  sidebarCollapsed: 36, // green menu, closed to icons
  phoneHeader: 30,      // top bar on phones
  tracking: 36,         // public tracking page
  invoice: 44,          // tax invoice
  receipt: 36,          // receipt
  label: 26,            // box labels
  settingsPreview: 32,  // invoice preview in Business Settings
}
export type LogoPlace = keyof typeof LOGO_HEIGHT

/** Used when no logo has been uploaded in Business Settings. */
export const DEFAULT_LOGO = '/logo.png'