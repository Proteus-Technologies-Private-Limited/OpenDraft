#!/bin/bash
# In Android's open-document picker (already showing), tap the file named $1, then Select if asked.
A=~/Library/Android/sdk/platform-tools/adb; S=${ANDROID_SERIAL:-emulator-5556}
find_xy() { $A -s $S shell uiautomator dump /sdcard/ui.xml >/dev/null; $A -s $S shell cat /sdcard/ui.xml | python3 -c "
import sys,re
x=sys.stdin.read(); want=sys.argv[1]
for m in re.finditer(r'text=\"([^\"]+)\"[^>]*bounds=\"\[(\d+),(\d+)\]\[(\d+),(\d+)\]\"',x):
  if m.group(1)==want: print((int(m.group(2))+int(m.group(4)))//2,(int(m.group(3))+int(m.group(5)))//2); break
" "$1"; }
xy=$(find_xy "$1"); [ -z "$xy" ] && { xy=$(find_xy "QA-Import"); [ -n "$xy" ] && { $A -s $S shell input tap $xy; sleep 2; xy=$(find_xy "$1"); }; }
[ -z "$xy" ] && { echo "file $1 not on screen"; exit 1; }
$A -s $S shell input tap $xy; sleep 2
sel=$(find_xy "Select"); [ -n "$sel" ] && { $A -s $S shell input tap $sel; sleep 2; }
echo "picked $1"
