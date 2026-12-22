# FI planner

A starting point for building your own retirement and financial independence calculator.

Off-the-shelf calculators rarely fit real life. Everyone has quirks that don't fit a generic form: a pension with a weird COLA, a side business, a rental property, healthcare subsidy cliffs, a specific tax situation, or a personal rule for when to cut spending. This repo gives you a working, tested baseline that you can easily reshape around your own numbers and rules, either by hand or with your own AI coding tool.

Out of the box, it replays a plan through every historical US market start year since 1871 and shows how often the money lasted. The core is plain JavaScript with no backend and no external runtime dependencies, paired with a React UI and an independent verification test suite so you can change the math and immediately check that nothing broke.

If you want to run your customized version privately without setting up hosting, the repo also includes a ready-to-use example for [Grafana Cloud Pages](https://grafana.com/pricing/) (free tier, no coding or AI assistant required).

![FI planner overview](docs/screenshots/overview.png)

**This is not financial advice.** Taxes are not modeled out of the box, all history is US only, and the past doesn't predict the future. Check big decisions with a professional.

## Make it yours

This is meant to be forked, cloned, and tailored. Point your coding assistant (Cursor, Claude Code, Copilot, etc.) at [AGENTS.md](AGENTS.md) and ask for the changes you actually need, for example:

- **Model your real life:** add tax brackets or Roth conversion ladders, healthcare/ACA cost tiers, rental income and maintenance, equity vesting, or country-specific pensions.
- **Change the rules:** write your own withdrawal strategy, guardrail logic, rebalancing triggers, or cash-buffer behavior in `src/engine/engine-v2.js`.
- **Swap the data:** replace or extend `src/engine/tape.csv` with non-US markets, bond ladders, or custom stress scenarios.
- **Run it anywhere:** keep the React UI in the free Grafana Cloud Pages example below, wrap it in Vite or Next.js by swapping `src/storage.ts` to `localStorage`, or run batch sweeps headless in Node.

Every change has a safety net. Run the verification suite (Node 22.18 or newer, no `npm install`) to check the engine against an independent simulator:

```sh
node tests/engine.test.mjs
```

## What's in the starting point

- **Simulation engine (`src/engine/engine-v2.js`):** plain JS, zero dependencies. Includes constant, sensible, percent-of-portfolio, 1/N, and annuity (VPW) withdrawals; stock/bond/cash glide paths and rebalancing; scheduled incomes and one-off costs; a down-market cash/bond runway; and conditional spending/work/gifting rules.
- **Scenario schema & pre-retirement math (`src/defaults.ts`):** typed defaults, import repair (`normalize`), and pre-retirement savings/gap projection (`preworkEffect`, `applyPrework`).
- **Markets like today (`src/eras/model.ts`):** compares current valuation, 10-year yield, inflation, and 5-year momentum against every January since 1881 and weights outcomes toward similar eras.
- **UI components (`src/*.tsx`):** interactive React frontend with charts, year-by-year detail, scenario save slots, and JSON/Markdown export.
- **Independent test suite (`tests/engine.test.mjs`):** compares the engine against a separate, minimal simulator and checks edge cases.

![Before you retire projection](docs/screenshots/before-you-retire.png)

## Example deployment: Grafana Cloud Pages (free tier)

### What is a Grafana Page?

A Grafana Page is a small interactive web app that lives inside your Grafana Cloud stack. You write it locally as a React and TypeScript project, build it with `gcx`, and Grafana hosts the built page for people who can access your stack. It appears alongside dashboards and reports instead of on a separate website, so this example needs no separate server, domain, database, or login. The [Grafana Pages documentation](https://grafana.com/docs/grafana-cloud/ai-tools/gcx/resources/build-grafana-pages/) covers creating, building, previewing, and publishing a page.

That is a useful fit for this planner because the calculations run in the browser, the historical CSV data ships with the page, and the only saved state is each user's own scenario. Publishing with `--unlisted` keeps the page private to you unless you choose to share it, and updating means editing the local files and pushing again. If you want a public website, a custom domain, a shared backend, or your own auth, you can move the same engine and React UI to Vite, Next.js, or a static host and swap the storage adapter in `src/storage.ts`.

If you want a private hosted copy without running a server or using an AI assistant, everything below is copy-paste.

**Phone or laptop?** Setup needs a laptop or desktop computer with a terminal. A phone alone will not do it, because installing `gcx` and running the Pages commands need a real shell. Once the page is published, you can open and use it from a phone browser. Apple laptops are fine: use Terminal and the macOS steps below.

If you point a desktop coding agent such as Claude Desktop, Cursor, or Claude Code at this repo, it still works through your computer: it downloads or clones these files, installs `gcx` if needed, opens your browser for Grafana sign-in approval, and creates a local `my-page` folder with the project. Review the commands it proposes before approving them, and never paste a password or token into chat. A phone chat app can explain the steps, but it cannot install `gcx` or build the local project for you.

**What you need:**
- A laptop or desktop computer (Windows, macOS, or Linux) with a terminal: PowerShell on Windows, Terminal on macOS or Linux.
- A Grafana Cloud account. The [free tier](https://grafana.com/pricing/) is enough at the time of writing. Self-managed Grafana doesn't have Pages.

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

To update later, download the new version (or make your own edits in `src/`), copy your `my-page` folder into it, and repeat steps 5 to 7 without `--unlisted`. Your saved settings stay.

### Editing and adding features in Grafana Pages

Once the page is on your stack, you can add features in two ways:

- **In the browser with Grafana Assistant:** Open the page in Grafana Cloud and choose **Edit** to start a private draft with Grafana Assistant. Describe what you want to add (for example, a tax estimate, a new chart, or a custom rule) and Assistant edits the page's source and rebuilds the preview. Publish the draft when you're happy with it. (Note: Assistant conversations use Grafana Assistant tokens on your stack.)
- **Locally with your own editor or AI coding tool:** Edit the files inside `my-page/src/` (if you made edits in the browser first, pull them down with `gcx pages drafts pull <page-slug> --context planner --dir my-page`). Run `node tests/engine.test.mjs` if you changed `engine-v2.js` or `defaults.ts`, then push to preview and publish when ready:

```sh
gcx pages drafts push --context planner --dir my-page
gcx pages drafts publish --context planner --dir my-page
```

Your saved scenarios stay intact across updates unless you change the field names in `defaults.ts`.

### Troubleshooting the Pages example

| What you see | What to do |
|---|---|
| `gcx` is not recognized | Open a new terminal. If that doesn't help, run the installer again and read its last lines. |
| Can I set this up on my phone? | No. Setup needs a computer terminal. Once published, the page works in a phone browser. |
| `unknown command "pages"` | Your `gcx` is old. Run the installer again. |
| A permission or 401 error | Repeat step 2. Publishing needs your own login, not a service account token. |
| `push` fails with Bad Gateway | Run it again. |
| The folder must be new or empty | Delete `my-page` or use another name. |
| Engine check: failed | The files didn't copy completely. Repeat steps 5 and 6. |
| `python: command not found` while rebuilding data on macOS | Use `python3` instead of `python`. You only need this for `tools/build_market_data.py`, not for normal use. |

## Data and credits

The market history is calculated from the dataset Robert J. Shiller publishes at [shillerdata.com](https://shillerdata.com), which he first used in *Irrational Exuberance*. It draws on S&P, Cowles Commission, US Treasury/Federal Reserve and Bureau of Labor Statistics figures. Shiller has no connection to this project and hasn't reviewed it.

- **Stocks:** S&P composite with dividends reinvested.
- **Bonds:** 10-year US Treasury total return.
- **Inflation:** US consumer price index.
- Years run December to December and use monthly averages, so they differ slightly from calendar-year returns quoted elsewhere. 1871 starts in January.

`tools/build_market_data.py` rebuilds the CSV files from his spreadsheet.

## Feedback and contributions

Questions, bug reports, and ideas are welcome as GitHub Issues. Pull requests are welcome too, especially changes that make the planner easier to tailor to other circumstances. If your change touches `src/engine/engine-v2.js` or `src/defaults.ts`, please run `node tests/engine.test.mjs` before opening it, and keep unrelated changes in separate PRs.

## License

The code is under the [MIT license](LICENSE). That license doesn't cover the underlying market data, which belongs to its sources.

FI planner is an independent personal project. Grafana and Grafana Cloud are trademarks of Grafana Labs and are mentioned here only as an example deployment target. This project is not affiliated with, endorsed or sponsored by Grafana Labs.
