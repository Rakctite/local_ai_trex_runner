@echo off
setlocal
cd /d "%LOCALAPPDATA%\RunnerQwen" || exit /b 1
runtime\llama-server.exe -m Qwen3VL-4B-Instruct-Q4_K_M.gguf --mmproj mmproj-Qwen3VL-4B-Instruct-Q8_0.gguf --alias qwen3-vl --host 127.0.0.1 --port 18081 --no-webui --cors-origins null -ngl 99 -c 4096 -np 1
