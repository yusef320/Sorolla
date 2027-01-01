# Loaded by dmgbuild with -D app=<signed bundle>
import os

files = [defines["app"]]
symlinks = {"Applications": "/Applications"}
icon = os.path.abspath("assets/Sorolla.icns")
background = os.path.abspath("dist/installer.png")
# Finder counts the title bar in WindowBounds. Keep all 360 points of the
# artwork visible, including the 16-point inset under the rounded panel.
title_bar_height = 32
window_rect = ((150, 150), (640, 360 + title_bar_height))
icon_locations = {"Sorolla.app": (184, 216), "Applications": (456, 216)}
icon_size = 100
text_size = 14
format = "UDZO"
