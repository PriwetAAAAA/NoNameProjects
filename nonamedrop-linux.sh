#!/usr/bin/env bash
# NoName Drop — версия для Linux (Simply Linux и другие дистрибутивы)
# Требуется: adb (android-tools), scrcpy, zenity. Проверка — при запуске.

set -u

APP="NoName Drop"
TITLE="NoName Drop — Linux"

msg()   { zenity --info --title="$TITLE" --width=420 --text="$1" 2>/dev/null; }
err()   { zenity --error --title="$TITLE" --width=420 --text="$1" 2>/dev/null; }
ask()   { zenity --question --title="$TITLE" --width=420 --text="$1" 2>/dev/null; }

have() { command -v "$1" >/dev/null 2>&1; }

# ---------- проверка зависимостей ----------
missing=""
have adb    || missing="$missing\n• adb (пакет android-tools или platform-tools)"
have scrcpy || missing="$missing\n• scrcpy"
have zenity || missing="$missing\n• zenity"

if [ -n "$missing" ]; then
  err "Не хватает программ:$missing

Установить можно так (нужны права администратора):
  sudo dnf install android-tools scrcpy zenity
  # или: sudo apt install adb scrcpy zenity

После установки запусти скрипт снова."
  exit 1
fi

# ---------- телефон ----------
device() {
  adb start-server >/dev/null 2>&1
  adb devices | awk 'NR>1 && $2=="device" {print $1; exit}'
}

wait_device() {
  local d
  d="$(device)"
  if [ -n "$d" ]; then echo "$d"; return 0; fi

  ( for i in $(seq 1 40); do
      adb devices | grep -qE '\sdevice$' && exit 0
      sleep 0.5
    done; exit 1 ) &
  local pid=$!

  zenity --info --title="$TITLE" --width=420 \
    --text="Подключи телефон кабелем и включи USB-отладку.\nЖду подключения…" 2>/dev/null &
  local zpid=$!

  wait $pid; local ok=$?
  kill $zpid 2>/dev/null

  if [ $ok -ne 0 ]; then
    err "Телефон не найден.\n\nПроверь кабель и «USB-отладку» в настройках разработчика."
    return 1
  fi
  device
}

# ---------- действия ----------
act_mirror() {
  local d; d="$(wait_device)" || return
  scrcpy -s "$d" --stay-awake --turn-screen-off &
}

act_send() {
  local d; d="$(wait_device)" || return
  local f
  f="$(zenity --file-selection --title="Что отправить на телефон?" 2>/dev/null)" || return
  [ -z "$f" ] && return
  ( adb -s "$d" push "$f" /sdcard/Download/ >/dev/null 2>&1 \
      && msg "Отправлено в /sdcard/Download/" \
      || err "Не удалось отправить файл." ) &
}

act_get() {
  local d; d="$(wait_device)" || return
  local dir="${HOME}/Downloads"
  mkdir -p "$dir"
  local path
  path="$(zenity --entry --title="Получить с телефона" --width=420 \
            --text="Путь на телефоне:" --entry-text="/sdcard/Download/" 2>/dev/null)" || return
  [ -z "$path" ] && return
  if adb -s "$d" shell "ls -d '$path'" >/dev/null 2>&1; then
    adb -s "$d" pull "$path" "$dir" >/dev/null 2>&1 && msg "Сохранено в $dir"
  else
    err "Такого пути на телефоне нет."
  fi
}

act_code() {
  local url="https://nonameprojects.ru/drop/"
  if have xdg-open; then xdg-open "$url" >/dev/null 2>&1 &
  else msg "Открой в браузере: $url"; fi
}

act_help() {
  msg "Как пользоваться:
1. Подключи телефон кабелем.
2. Включи USB-отладку: Настройки → О телефоне → 7 тапов по «Номер сборки» → Для разработчиков → USB-отладка.
3. Выбери действие в меню.

Передача по коду (без кабеля) — откроется сайт в браузере."
}

# ---------- меню ----------
while true; do
  d="$(device)"
  status="Телефон: не подключён"
  [ -n "$d" ] && status="Телефон: $d"

  choice="$(zenity --list --title="$TITLE" --width=460 --height=330 \
    --text="<b>$APP</b>\n$status" \
    --column="Действие" --hide-header \
    "1" "Зеркало экрана" \
    "2" "Отправить файл на телефон" \
    "3" "Получить файл с телефона" \
    "4" "Drop по коду (в браузере)" \
    "5" "Как пользоваться" \
    2>/dev/null)" || break

  case "$choice" in
    "Зеркало экрана")            act_mirror ;;
    "Отправить файл на телефон") act_send ;;
    "Получить файл с телефона")  act_get ;;
    "Drop по коду (в браузере)") act_code ;;
    "Как пользоваться")          act_help ;;
    *) break ;;
  esac
done
