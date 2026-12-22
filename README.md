# FI planner for Grafana Cloud

A retirement calculator that runs as a private page in your own Grafana Cloud stack. It replays your plan through every start year since 1871 and shows how often the money lasted.

You can set savings, spending strategy, stock/bond mix, income such as Social Security, one-off costs, a cash buffer for bad years, and rules like "work part time if the portfolio drops". It also shows how your plan did in past years that looked most like today's market.

**This is not financial advice.** Taxes are not modeled, all history is US only, and the past doesn't predict the future. Check big decisions with a professional.

You don't need an AI assistant, a data source, or any coding. If you do use a coding agent, point it at [AGENTS.md](AGENTS.md).

## What you need

- A Grafana Cloud account. The [free tier](https://grafana.com/pricing/) is enough at the time of writing. Self-managed Grafana doesn't have Pages.
- A terminal: PowerShell on Windows, Terminal on macOS or Linux.

Grafana Pages is in public preview and the `gcx pages` commands are marked experimental, so a step may change.

## Install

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

## Using it

The page opens with an example, not your numbers. Change anything on the left and the results update. Your settings save to your own Grafana user, so other people who open the page start from the example. **Scenarios** has named save slots, and export and import for backups.

## Update

Download the new version, copy your `my-page` folder into it, then repeat steps 5 to 7 without `--unlisted`. Your saved settings stay.

## If something goes wrong

| What you see | What to do |
|---|---|
| `gcx` is not recognized | Open a new terminal. If that doesn't help, run the installer again and read its last lines. |
| `unknown command "pages"` | Your `gcx` is old. Run the installer again. |
| A permission or 401 error | Repeat step 2. Publishing needs your own login, not a service account token. |
| `push` fails with Bad Gateway | Run it again. |
| The folder must be new or empty | Delete `my-page` or use another name. |
| Engine check: failed | The files didn't copy completely. Repeat steps 5 and 6. |

## How it works

`src/engine/engine-v2.js` runs one simulation for each start year with enough history after it. Withdrawals happen at the start of each year and returns follow. Amounts are in today's dollars unless you switch to nominal.

To check the math yourself, install [Node](https://nodejs.org) 22.18 or newer and run `node tests/engine.test.mjs`. It compares the engine with a separate, simpler simulator.

## Data and credits

The market history is calculated from the dataset Robert J. Shiller publishes at [shillerdata.com](https://shillerdata.com), which he first used in *Irrational Exuberance*. It draws on S&P, Cowles Commission, US Treasury/Federal Reserve and Bureau of Labor Statistics figures. Shiller has no connection to this project and hasn't reviewed it.

- **Stocks:** S&P composite with dividends reinvested.
- **Bonds:** 10-year US Treasury total return.
- **Inflation:** US consumer price index.
- Years run December to December and use monthly averages, so they differ slightly from calendar-year returns quoted elsewhere. 1871 starts in January.

`tools/build_market_data.py` rebuilds the files from his spreadsheet.

## License

The code is under the [MIT license](LICENSE). That license doesn't cover the underlying market data, which belongs to its sources.

This is a personal project, not a Grafana Labs product, and Grafana Labs doesn't support it. Grafana is a trademark of Grafana Labs.
