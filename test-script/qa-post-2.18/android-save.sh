#!/bin/bash
# Tap SAVE in Android's "save to" sheet; print the file name it offered.
A=~/Library/Android/sdk/platform-tools/adb; S=${ANDROID_SERIAL:-emulator-5556}
$A -s $S shell uiautomator dump /sdcard/ui.xml >/dev/null
xml=$($A -s $S shell cat /sdcard/ui.xml)
name=$(echo "$xml" | grep -o 'resource-id="android:id/title"[^>]*' | head -1)
echo "$xml" | python3 -c '
import sys,re
x=sys.stdin.read()
names=re.findall(r"text=\"([^\"]+\.(?:zip|md|pdf|csv|txt|fdx|odraft|fountain|docx))\"",x)
print("offered:", names[-1] if names else "?")
m=re.search(r"text=\"(SAVE|Save)\"[^>]*bounds=\"\[(\d+),(\d+)\]\[(\d+),(\d+)\]\"",x)
if not m: sys.exit("no SAVE button on screen")
x1,y1,x2,y2=map(int,m.groups()[1:])
print((x1+x2)//2,(y1+y2)//2)
' > /tmp/qa_save_$$ || { cat /tmp/qa_save_$$; exit 1; }
head -1 /tmp/qa_save_$$
read X Y < <(tail -1 /tmp/qa_save_$$); rm -f /tmp/qa_save_$$
$A -s $S shell input tap $X $Y
sleep 3
