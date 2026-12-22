# FI planner

A self-contained retirement and financial independence simulation framework. It replays a plan through every historical US market start year since 1871 and shows how often the money lasted.

The core is plain JavaScript with no backend and no external runtime dependencies: an engine, a scenario schema, a market-similarity model, a React UI, and a verification test suite. You can run it headless in Node, drop it into your own React app, or point your own AI coding tool at it to customize strategies, rules, and layouts.

If you just want to run it privately without setting up hosting, the repo also includes a ready-to-use example for [Grafana Cloud Pages](https://grafana.com/pricing/) (free tier, no coding or AI assistant required).

**This is not financial advice.** Taxes are not modeled, all history is US only, and the past doesn't predict the future. Check big decisions with a professional.

## What's in the framework

- **Simulation engine (`src/engine/engine-v2.js`):** plain JS, zero dependencies. Supports constant, sensible, percent-of-portfolio, 1/N, and annuity (VPW) withdrawals; stock/bond/cash glide paths and rebalancing; scheduled incomes and one-off costs; a down-market cash/bond runway; and conditional spending/work/gifting rules.
- **Scenario schema & pre-retirement math (`src/defaults.ts`):** typed defaults, import repair (`normalize`), and pre-retirement savings/gap projection (`preworkEffect`, `applyPrework`).
- **Markets like today (`src/eras/model.ts`):** compares current valuation, 10-year yield, inflation, and 5-year momentum against every January since 1881 and weights outcomes toward similar eras.
- **UI components (`src/*.tsx`):** interactive React frontend with charts, year-by-year detail, scenario save slots, and JSON/Markdown export.
- **Independent test suite (`tests/engine.test.mjs`):** runs in Node 22.18+ with no install; compares the engine against a separate, minimal simulator.

## Using it with your own AI tools

Point your coding assistant (Cursor, Claude Code, Copilot, etc.) at [AGENTS.md](AGENTS.md). Because the engine, data, and tests are small and self-contained, an agent can:

- Add custom withdrawal strategies, tax approximations, or rule actions and verify them with `node tests/engine.test.mjs`.
- Wrap the React UI in Vite, Next.js, or any local/static host by swapping out `src/storage.ts` (currently wired to `userStorage` for the Pages example; `localStorage` or a JSON file works anywhere else).
- Run batch sweeps or sensitivity analyses directly against `src/engine/engine-v2.js` in Node.

To verify the math right now (Node 22.18 or newer, no `npm install`):

```sh
node tests/engine.test.mjs
```

## Example deployment: Grafana Cloud Pages (free tier)

If you want a private hosted copy without running a server or using an AI assistant, Grafana Cloud Pages is a convenient free example. Everything below is copy-paste.

**What you need:**
- A Grafana Cloud account. The [free tier](https://grafana.com/pricing/) is enough at the time of writing. Self-managed Grafana doesn't have Pages.
- A terminal: PowerShell on Windows, Terminal on macOS or Linux.

Grafana Pages is in public preview and the `gcx pages` commands are marked experimental, so a step may change.

**1. Install `gcx`, Grafana's command line tool.**

macOS or Linux:

```sh
curl -fsSL https://raw.githubusercontent.com/grafana/gcx/main/scripts/install.sh | sh
```

Windows PowerShell:

```powershell
irm https://raw.githubusercontent.com/grafana/gcx/main/scripts/install.ps1 | iex
```

Close the terminal and open a new one. `gcx --version` should print a version.

**2. Sign in.** Replace `YOUR-STACK` with the name in your Grafana address. A browser window opens for you to approve.

```sh
gcx login planner --server https://YOUR-STACK.grafana.net --oauth
```

No account yet? Run `gcx signup` first.

**3. Download this project.** On the GitHub page, choose **Code**, then **Download ZIP**, and unzip it. In the terminal, go into the unzipped folder, the one that contains this README:

```sh
cd path/to/the/unzipped/folder
```

**4. Create an empty page on your stack.** This makes a new folder called `my-page`.

```sh
gcx pages drafts create --context planner --title "FI planner" --dir my-page
```

**5. Put the planner in it.**

macOS or Linux:

```sh
rm -rf my-page/src
cp -R src pages.bindings.json pages.design.json my-page/
```

Windows PowerShell:

```powershell
Remove-Item -Recurse -Force my-page\src
Copy-Item -Recurse -Force src, pages.bindings.json, pages.design.json my-page
```

**6. Build it.**

```sh
gcx pages drafts push --context planner --dir my-page
```

The output includes a link to your draft. Open it to try the planner. The bottom of the page should say **Engine check: passed**.

**7. Publish it,** so it stays in your Pages list. With `--unlisted`, only you can open it.

```sh
gcx pages drafts publish --context planner --dir my-page --unlisted
```

Keep the `my-page` folder. You need it for updates.

### Using and updating the Pages example

The page opens with an example, not your numbers. Change anything on the left and the results update. Settings save under your own login, so other people who open the page start from the example. **Scenarios** has named save slots, and export and import for backups.

To update later, download the new version, copy your `my-page` folder into it, and repeat steps 5 to 7 without `--unlisted`. Your saved settings stay.

### Troubleshooting the Pages example

| What you see | What to do |
|---|---|
| `gcx` is not recognized | Open a new terminal. If that doesn't help, run the installer again and read its last lines. |
| `unknown command "pages"` | Your `gcx` is old. Run the installer again. |
| A permission or 401 error | Repeat step 2. Publishing needs your own login, not a service account token. |
| `push` fails with Bad Gateway | Run it again. |
| The folder must be new or empty | Delete `my-page` or use another name. |
| Engine check: failed | The files didn't copy completely. Repeat steps 5 and 6. |

## Data and credits

The market history is calculated from the dataset Robert J. Shiller publishes at [shillerdata.com](https://shillerdata.com), which he first used in *Irrational Exuberance*. It draws on S&P, Cowles Commission, US Treasury/Federal Reserve and Bureau of Labor Statistics figures. Shiller has no connection to this project and hasn't reviewed it.

- **Stocks:** S&P composite with dividends reinvested.
- **Bonds:** 10-year US Treasury total return.
- **Inflation:** US consumer price index.
- Years run December to December and use monthly averages, so they differ slightly from calendar-year returns quoted elsewhere. 1871 starts in January.

`tools/build_market_data.py` rebuilds the CSV files from his spreadsheet.

## License

The code is under the [MIT license](LICENSE). That license doesn't cover the underlying market data, which belongs to its sources.

FI planner is an independent personal project. Grafana and Grafana Cloud are trademarks of Grafana Labs and are mentioned here only as an example deployment target. This project is not affiliated with, endorsed or sponsored by Grafana Labs.
