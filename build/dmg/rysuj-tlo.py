# Tło instalatora .dmg (660×420 + @2x): jasne, ciepłe tło i sama strzałka – bez napisów, więc pasuje w każdym języku.
# python3 build/dmg/rysuj-tlo.py build/dmg
import cairocffi as cairo, sys
W, H = 660, 420
def draw(scale, out):
    s = cairo.ImageSurface(cairo.FORMAT_ARGB32, W * scale, H * scale); c = cairo.Context(s); c.scale(scale, scale)
    # jasne tło jak jasne sekcje strony (podpisy ikon w Finderze są ciemne)
    c.set_source_rgb(.953, .941, .910); c.paint()
    # strzałka od aplikacji do folderu Aplikacje, w kolorze trawy z ikony (ikony stoją na wysokości 205 – ustawienia.py)
    y = 205; x0, x1 = 262, 398
    c.set_line_cap(cairo.LINE_CAP_ROUND); c.set_line_join(cairo.LINE_JOIN_ROUND)
    c.set_source_rgb(.275, .510, .176); c.set_line_width(7)
    for i in range(3):
        a = x0 + i * 34; c.move_to(a, y); c.line_to(a + 18, y); c.stroke()
    c.move_to(364, y); c.line_to(x1 - 2, y); c.stroke()
    c.move_to(x1 - 22, y - 20); c.line_to(x1, y); c.line_to(x1 - 22, y + 20); c.stroke()
    s.write_to_png(out)
draw(1, sys.argv[1] + '/background.png'); draw(2, sys.argv[1] + '/background@2x.png')
