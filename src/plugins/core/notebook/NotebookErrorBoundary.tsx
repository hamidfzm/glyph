import { Component, type ReactNode } from "react";
import { NotebookError } from "./NotebookError";

interface Props {
  /** The notebook's text: a new one renders again after a failure. */
  text: string;
  children: ReactNode;
}

interface State {
  text: string;
  error: string | null;
}

/** A cell that throws while rendering shows the error state instead of an empty view. */
export class NotebookErrorBoundary extends Component<Props, State> {
  state: State = { text: this.props.text, error: null };

  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    return props.text === state.text ? null : { text: props.text, error: null };
  }

  static getDerivedStateFromError(err: unknown): Partial<State> {
    return { error: err instanceof Error ? err.message : String(err) };
  }

  render() {
    if (this.state.error !== null) return <NotebookError detail={this.state.error} />;
    return this.props.children;
  }
}
