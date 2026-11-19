import { mountTree } from 'acorn-plugin-sdk'
import { solidTree } from 'acorn-plugin-sdk/remote'
import { SettingsPage } from './SettingsPage.tsx'

// The one place the manifest names: the settings page's body.
mountTree({ settings: solidTree(SettingsPage) })
