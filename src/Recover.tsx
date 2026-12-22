import { Component, ReactNode } from 'react';
import { grafana } from '@grafana/pages';
import { CUR_KEY } from './storage';

/** If the page crashes on a saved scenario, offer a way back instead of a blank page. Named slots are kept. */
export class Recover extends Component<{ children: ReactNode }, { error: string | null; note: string }> {
  state = { error: null as string | null, note: '' };
  static getDerivedStateFromError(e: unknown) { return { error: String((e as Error)?.message || e) }; }
  reset = async () => {
    try { await grafana.userStorage.deleteItem(CUR_KEY); this.setState({ error: null, note: '' }); }
    catch { this.setState({ note: 'Could not clear it. Try again in a few seconds.' }); }
  };
  render() {
    if (this.state.error === null) return this.props.children;
    return <div className="fi-page">
      <h1 className="dm-page-title">FI planner</h1>
      <p>Something in your saved scenario stopped the page ({this.state.error}).</p>
      <button className="dm-button" onClick={this.reset}>Go back to the example scenario</button>
      <p className="dm-caption">This clears the current scenario. Scenarios you saved by name are kept. {this.state.note}</p>
    </div>;
  }
}
