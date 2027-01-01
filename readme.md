# opencode-openrouter-deals

A TUI plugin for [OpenCode](https://opencode.ai) that monitors real-time `:floor` pricing for your favorite models on OpenRouter, highlighting the cheapest providers within your budget alongside your remaining OpenRouter credit balance and total usage.

![OpenRouter Deals Toast Preview](https://files.catbox.moe/dl5soc.jpg)

## Features

- Automatic price check on OpenCode startup and every 10 minutes in the background
- Live OpenRouter credit balance and total spend (`BAL: $... | USED: $...`) displayed directly in the toast header
- Instant toast notification whenever a price change is detected
- Smart provider selection that picks the best endpoint matching both Input and Output price limits
- Automatic sorting from the cheapest to the most expensive model
- Manual refresh via slash command (`/prices` or `/deals`) directly in the prompt input

## Installation

Choose **one** of the following methods. OpenCode will automatically download and cache the package from npm.

### Option 1: Using OpenCode CLI (Quickest)

Run this command in any terminal. OpenCode will install the plugin and automatically add it to your global configuration file (`~/.config/opencode/opencode.json`):

```bash
opencode plugin add opencode-openrouter-deals
```

### Option 2: Manual Configuration

Alternatively, add the plugin directly to your global config (`~/.config/opencode/opencode.json`) or to a project-level `opencode.json`. OpenCode will download and activate it automatically on the next startup:

```json
{
  "$schema": "https://opencode.ai",
  "plugins": [
    "opencode-openrouter-deals"
  ]
}
```

## OpenRouter Balance & Usage Display (Optional)

When `showBalance` is enabled (default: `true`), the plugin automatically checks for an OpenRouter key in the following order:

1. **`OPENROUTER_MGMT_KEY` environment variable** *(Recommended)* — Displays both your **remaining account credits** (`total_credits - total_usage`) and **total spend** (`total_usage`). You can generate a read-only Management Key in your OpenRouter account settings.
2. **`OPENROUTER_API_KEY` or OpenCode's local `auth.json`** — Automatically falls back to your standard API key if already configured in OpenCode, displaying the remaining budget if a spending limit is set on that key.

### How to Set and Activate `OPENROUTER_MGMT_KEY`

**Linux / macOS (Bash / Zsh):**
Add the variable permanently to your shell profile (`~/.bashrc` or `~/.zshrc`) and reload it:

```bash
echo 'export OPENROUTER_MGMT_KEY="sk-or-v1-your-management-key"' >> ~/.bashrc
source ~/.bashrc
```
*(If you use Zsh on macOS/Linux, replace `~/.bashrc` with `~/.zshrc`.)*

**Windows (PowerShell):**
Save the variable permanently for your user account and load it into the current session:

```powershell
setx OPENROUTER_MGMT_KEY "sk-or-v1-your-management-key"
$env:OPENROUTER_MGMT_KEY = "sk-or-v1-your-management-key"
```
> **Note:** `setx` saves the variable permanently in your Windows user profile (`HKEY_CURRENT_USER\Environment`) for all future terminal sessions, while `$env:OPENROUTER_MGMT_KEY` activates it immediately in your currently open PowerShell window without needing to restart first.

### Security Notes & Cleanup

- **Never hardcode keys:** Your API keys are read strictly at runtime from your local environment or OpenCode's `auth.json` and are never stored in the plugin files.
- **Clear shell history (Optional):** Running commands with keys in plain text saves them in your local terminal history (`~/.bash_history`, `~/.zsh_history`, or PowerShell's `ConsoleHost_history.txt`). You can clear your PowerShell command history after setup with:
  ```powershell
  Remove-Item (Get-PSReadlineOption).HistorySavePath
  ```
- **How to remove the variable later:**
  - **Windows (PowerShell):** `reg delete "HKCU\Environment" /V OPENROUTER_MGMT_KEY /F`
  - **Linux / macOS:** Remove the `export OPENROUTER_MGMT_KEY=...` line from `~/.bashrc` or `~/.zshrc` and restart your terminal.

*(If no key or spending limit is found, the balance badge is hidden automatically).*

## Configuration (Optional)

By default, the plugin tracks a built-in watchlist with `maxIn: 0.12`, `maxOut: 0.30` (`$/1M tokens`), and `showBalance: true`.

To customize your watchlist, price limits, balance display, or check interval, edit your `opencode.json` file and pass an options object:

```json
{
  "$schema": "https://opencode.ai",
  "plugins": [
    {
      "package": "opencode-openrouter-deals",
      "options": {
        "maxIn": 0.12,
        "maxOut": 0.30,
        "checkIntervalMinutes": 10,
        "showBalance": true,
        "watchlist": [
          { "id": "deepseek/deepseek-v4.1-flash-1214", "label": "DeepSeek V4.1 Flash" },
          { "id": "tencent/hy4.1-flash", "label": "Tencent Hy4.1 Flash" }
        ]
      }
    }
  ]
}
```

## License

MIT
