@echo off
rem Commander-facing CLI: appends a dispatch request to the plugin queue.
node "%~dp0workbench.mjs" %*
