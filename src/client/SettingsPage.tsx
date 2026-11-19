import { createSignal, onCleanup, Show } from 'solid-js'
import type { AcornBridge } from 'acorn-plugin-sdk'
import {
  Alert,
  Button,
  ConfirmButton,
  Inline,
  KeyValueEditor,
  Meter,
  SettingsSection,
  Stack,
  Text,
} from 'acorn-plugin-sdk/remote'
import {
  CANCEL_PATH,
  DELETE_PATH,
  DICTIONARY_PATH,
  DOWNLOAD_PATH,
  RESTART_PATH,
  STATE_PATH,
  STATUS_CHANNEL,
  type VoiceState,
} from '../wire.ts'

// Settings > Machines > Voice input. The node half owns the model, the engine, and the dictionary;
// this page shows them and asks. Nothing downloads until the person confirms the size.

const megabytes = (bytes: number) => `${Math.round(bytes / 1_000_000).toLocaleString()} MB`
const message = (failure: unknown) => (failure instanceof Error ? failure.message : String(failure))

const ENGINE_LINE = {
  stopped: 'Starts with your first dictation.',
  loading: 'Loading the model.',
  ready: 'Ready.',
  failed: 'The speech engine failed.',
} as const

export function SettingsPage(props: { bridge: AcornBridge }) {
  const [state, setState] = createSignal<VoiceState | null>(null)
  const [failure, setFailure] = createSignal<string | null>(null)
  const ask = async (work: () => Promise<VoiceState>) => {
    setFailure(null)
    try {
      setState(await work())
    } catch (error) {
      setFailure(message(error))
    }
  }
  const load = () => ask(() => props.bridge.api.get<VoiceState>(STATE_PATH))
  void load()
  onCleanup(props.bridge.events.on(STATUS_CHANNEL, () => void load()))
  const post = (path: string) => ask(() => props.bridge.api.post<VoiceState>(path))

  return (
    <>
      <SettingsSection
        id="model"
        label="Speech model"
        description="Dictation in the agent composer is turned into text on this Node. Nothing is sent to a cloud service."
      >
        <Show when={state()}>
          {(current) => (
            <Stack gap="row">
              <Text>
                {current().model.name} · {current().model.languages} · {megabytes(current().model.bytes)}
              </Text>
              <Text tone="muted">Licence: {current().model.licence}. Runs on sherpa-onnx, Apache-2.0.</Text>
              <Show
                when={current().download}
                fallback={
                  <Show
                    when={current().model.downloaded}
                    fallback={
                      <Inline>
                        <ConfirmButton
                          variant="solid"
                          confirmLabel={`Download ${megabytes(current().model.bytes)}?`}
                          onConfirm={() => void post(DOWNLOAD_PATH)}
                        >
                          Download
                        </ConfirmButton>
                      </Inline>
                    }
                  >
                    <Text>{current().problem && current().engine === 'failed' ? current().problem : ENGINE_LINE[current().engine]}</Text>
                    <Inline>
                      <Show when={current().engine === 'failed'}>
                        <Button onPress={() => void post(RESTART_PATH)}>Try again</Button>
                      </Show>
                      <ConfirmButton tone="danger" confirmLabel="Delete the model?" onConfirm={() => void post(DELETE_PATH)}>
                        Delete
                      </ConfirmButton>
                    </Inline>
                  </Show>
                }
              >
                {(progress) => (
                  <>
                    <Meter value={progress().total ? progress().received / progress().total : 0} label="Download progress" size="md" />
                    <Text>
                      {megabytes(progress().received)} of {megabytes(progress().total)}
                    </Text>
                    <Inline>
                      <Button onPress={() => void post(CANCEL_PATH)}>Cancel</Button>
                    </Inline>
                  </>
                )}
              </Show>
              <Show when={current().problem && current().engine !== 'failed'}>
                <Alert>{current().problem}</Alert>
              </Show>
            </Stack>
          )}
        </Show>
      </SettingsSection>
      <SettingsSection
        id="dictionary"
        label="Dictionary"
        description="Words the model gets wrong, and what to write instead. Whole words, ignoring case."
      >
        <KeyValueEditor
          ariaLabel="Dictionary"
          enableColumn={false}
          keyPlaceholder="What it writes"
          valuePlaceholder="What you want"
          rows={(state()?.dictionary ?? []).map((entry) => ({ key: entry.heard, value: entry.write, enabled: true }))}
          onChange={(rows: { key: string; value: string }[]) =>
            void ask(() =>
              props.bridge.api.put<VoiceState>(
                DICTIONARY_PATH,
                rows.map((row) => ({ heard: row.key, write: row.value })),
              ),
            )
          }
        />
      </SettingsSection>
      <Show when={failure()}>{(text) => <Alert>{text()}</Alert>}</Show>
    </>
  )
}
