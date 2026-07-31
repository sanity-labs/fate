import { Button, Card, Code, Stack, Text } from "@sanity/ui";
import { Component, type ReactNode } from "react";

type Props = { children: ReactNode };
type State = { error: Error | null };

export class ToolErrorBoundary extends Component<Props, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override render() {
    const { error } = this.state;
    if (!error) {
      return this.props.children;
    }

    return (
      <Card height="fill" padding={5} tone="critical">
        <Stack space={4}>
          <Text size={2} weight="semibold">
            The fate tool crashed
          </Text>
          <Code size={1}>{error.message}</Code>
          <Button
            mode="ghost"
            onClick={() => this.setState({ error: null })}
            text="Retry"
            tone="critical"
          />
        </Stack>
      </Card>
    );
  }
}
