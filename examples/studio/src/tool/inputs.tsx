import { TextArea, TextInput } from "@sanity/ui";
import { startTransition, useOptimistic, type ComponentProps } from "react";

/**
 * Text inputs on modern React primitives only, no draft state:
 *
 * - `value` is the live cache value (`useLiveView` upstream), so remote edits
 *   stream straight into the field.
 * - `useOptimistic(value)` overlays what the user just typed while the
 *   dispatched actions are still pending, and hands back to the live value
 *   once they settle (fate's own `optimistic` payload has usually written the
 *   cache by then, so the handoff is seamless — and on failure fate rolls the
 *   cache back and the field follows).
 * - `action` is a `useActionState` dispatch, so every keystroke's mutation is
 *   serialized through the action queue in order.
 */
type FateInputProps<Base> = Omit<Base, "action" | "onChange" | "value"> & {
  action: (next: string) => unknown;
  value: string;
};

export function FateTextInput({
  action,
  value,
  ...props
}: FateInputProps<ComponentProps<typeof TextInput>>) {
  const [optimisticValue, setOptimisticValue] = useOptimistic(value);

  return (
    <TextInput
      {...props}
      onChange={(event) => {
        const next = event.currentTarget.value;
        startTransition(async () => {
          setOptimisticValue(next);
          await action(next);
        });
      }}
      value={optimisticValue}
    />
  );
}

export function FateTextArea({
  action,
  value,
  ...props
}: FateInputProps<ComponentProps<typeof TextArea>>) {
  const [optimisticValue, setOptimisticValue] = useOptimistic(value);

  return (
    <TextArea
      {...props}
      onChange={(event) => {
        const next = event.currentTarget.value;
        startTransition(async () => {
          setOptimisticValue(next);
          await action(next);
        });
      }}
      value={optimisticValue}
    />
  );
}
