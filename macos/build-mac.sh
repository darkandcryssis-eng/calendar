#!/bin/bash
# Собирает ChronoGlass.app (приложение + виджет) и готовый к отправке ChronoGlass.dmg.
# Запуск на Mac:  bash macos/build-mac.sh
set -euo pipefail

cd "$(dirname "$0")"
MACOS_DIR="$(pwd)"
ROOT="$(cd .. && pwd)"
BUILD="$MACOS_DIR/.build"
XCODEGEN_VERSION="2.49.0"

say() { printf "\n\033[1;35m▸ %s\033[0m\n" "$1"; }
fail() { printf "\n\033[1;31m✕ %s\033[0m\n" "$1"; exit 1; }

say "Проверяю Xcode"
if ! xcodebuild -version >/dev/null 2>&1; then
  fail "Нужен полный Xcode (бесплатно в App Store). После установки откройте его один раз и выполните:
  sudo xcode-select -s /Applications/Xcode.app/Contents/Developer"
fi
xcodebuild -version | head -1

say "Готовлю веб-часть приложения"
WEB="$MACOS_DIR/WebBundle/web"
rm -rf "$MACOS_DIR/WebBundle"
mkdir -p "$WEB"
cp "$ROOT"/index.html "$ROOT"/styles.css "$ROOT"/app.js "$ROOT"/theme-boot.js "$ROOT"/manifest.webmanifest "$WEB/"
cp -R "$ROOT/fonts" "$ROOT/icons" "$WEB/"

say "Генерирую проект Xcode"
if command -v xcodegen >/dev/null 2>&1; then
  XCODEGEN="xcodegen"
else
  XCODEGEN="$BUILD/tools/xcodegen/bin/xcodegen"
  if [ ! -x "$XCODEGEN" ]; then
    mkdir -p "$BUILD/tools"
    curl -fsSL "https://github.com/yonaskolb/XcodeGen/releases/download/${XCODEGEN_VERSION}/xcodegen.zip" -o "$BUILD/tools/xcodegen.zip"
    unzip -q -o "$BUILD/tools/xcodegen.zip" -d "$BUILD/tools"
    rm -f "$BUILD/tools/xcodegen.zip"
  fi
fi
"$XCODEGEN" generate --spec project.yml --quiet

say "Собираю приложение и виджет (Apple Silicon + Intel)"
rm -rf "$BUILD/sym"
xcodebuild \
  -project ChronoGlass.xcodeproj \
  -target ChronoGlass \
  -configuration Release \
  SYMROOT="$BUILD/sym" \
  ARCHS="arm64 x86_64" ONLY_ACTIVE_ARCH=NO \
  CODE_SIGN_IDENTITY=- CODE_SIGN_STYLE=Manual DEVELOPMENT_TEAM= \
  -quiet build

APP="$BUILD/sym/Release/ChronoGlass.app"
APPEX="$APP/Contents/PlugIns/ChronoGlassWidget.appex"
[ -d "$APP" ] || fail "Сборка не создала ChronoGlass.app"
[ -d "$APPEX" ] || fail "Виджет не попал внутрь приложения"

say "Подписываю (ad-hoc, без аккаунта Apple)"
codesign --force --sign - --entitlements Widget/ChronoGlassWidget.entitlements "$APPEX"
codesign --force --sign - --entitlements App/ChronoGlass.entitlements "$APP"
codesign --verify --deep --strict "$APP"
lipo -archs "$APP/Contents/MacOS/ChronoGlass"

say "Упаковываю ChronoGlass.dmg"
mkdir -p "$ROOT/dist"
STAGE="$BUILD/dmg"
rm -rf "$STAGE"
mkdir -p "$STAGE"
cp -R "$APP" "$STAGE/"
ln -s /Applications "$STAGE/Applications"
cp "$MACOS_DIR/install-ru.txt" "$STAGE/Как установить.txt"
rm -f "$ROOT/dist/ChronoGlass.dmg"
hdiutil create -volname "ChronoGlass" -srcfolder "$STAGE" -ov -format UDZO "$ROOT/dist/ChronoGlass.dmg" >/dev/null

say "Упаковываю ChronoGlass.zip"
ZSTAGE="$BUILD/zip/ChronoGlass"
rm -rf "$BUILD/zip"
mkdir -p "$ZSTAGE"
cp -R "$APP" "$ZSTAGE/"
cp "$MACOS_DIR/install-ru.txt" "$ZSTAGE/Как установить.txt"
rm -f "$ROOT/dist/ChronoGlass.zip"
(cd "$BUILD/zip" && ditto -c -k --sequesterRsrc --keepParent ChronoGlass "$ROOT/dist/ChronoGlass.zip")

say "Готово"
echo "Файлы для отправки: $ROOT/dist/ChronoGlass.dmg и $ROOT/dist/ChronoGlass.zip"
echo "Проверить у себя:  open \"$ROOT/dist/ChronoGlass.dmg\""
