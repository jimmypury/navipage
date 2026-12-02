# Font Awesome 4.7.0 icon class names.
#
# Independent allow-list used by tests/presets.test.mjs to validate the `icon`
# field of the new dev preset (configs/default.json). The page loads FA 4.7.0
# from `//cdn.jimmyho.net/npm/font-awesome@4.7.0/css/font-awesome.min.css`
# (index.html), so only these classes render an icon.
#
# Provenance: every `.fa-<name>:before` rule in the released 4.7.0 stylesheet.
# The identical class set (786 entries) was confirmed from three separate
# distributors of the font-awesome@4.7.0 npm package:
#   cdn.jimmyho.net, cdn.jsdelivr.net, unpkg.com
#
# This file is static data. It is intentionally NOT derived from any config
# under test, and the tests never make network requests to validate icons.
# Upgrade this list only together with the Font Awesome version in index.html.
