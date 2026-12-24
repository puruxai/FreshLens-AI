# Out-of-Scope (OOD) Test Set

This directory is populated by `ml/build_ood_test.py` with 100 non-produce images:
- 70 CIFAR-10 test images from non-produce classes (`airplane`, `automobile`, `bird`, `cat`, `deer`, `dog`, `ship`, `truck`), resized to 224x224
- 10 blank images (white, black, gray shades)
- 10 random Gaussian and uniform noise images
- 10 solid-color images (green, brown, red, blue, yellow, etc.)

Image files in this folder are gitignored and used to measure out-of-scope abstention (`Unsure` rate / false-acceptance rate).
