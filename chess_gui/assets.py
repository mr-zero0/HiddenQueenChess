"""
Asset loading, scaling, theming, and sound synthesis for Hidden Queen Chess GUI.
"""
import os
import math
import random
import wave
import io
import pygame

# Color palettes
THEMES = {
    'battleground': {
        'name': 'Stone Battleground',
        'light': (168, 156, 134),    # Weathered limestone
        'dark': (68, 74, 82),        # Dark basalt slate
        'highlight': (247, 220, 90, 120),
        'last_move': (214, 175, 72, 105),
        'check': (220, 50, 40, 175),
        'board_bg': (28, 26, 24),
        'textured': True,
    },
    'ocean_slate': {
        'name': 'Ocean Slate',
        'light': (120, 155, 185),    # #789bb9
        'dark': (78, 127, 167),      # #4e7fa7
        'highlight': (247, 247, 105, 140),
        'last_move': (205, 210, 106, 120),
        'check': (231, 76, 60, 180),
        'board_bg': (35, 45, 60),
    },
    'classic_wood': {
        'name': 'Classic Wood',
        'light': (240, 217, 181),    # #f0d9b5
        'dark': (181, 136, 99),      # #b58863
        'highlight': (255, 255, 100, 140),
        'last_move': (205, 210, 106, 120),
        'check': (220, 60, 60, 180),
        'board_bg': (40, 30, 20),
    },
    'emerald_forest': {
        'name': 'Emerald Forest',
        'light': (235, 236, 208),
        'dark': (115, 149, 82),
        'highlight': (255, 255, 100, 140),
        'last_move': (186, 202, 68, 120),
        'check': (231, 76, 60, 180),
        'board_bg': (30, 40, 30),
    }
}

DARK_BG = (24, 28, 36)
PANEL_BG = (32, 38, 50)
PANEL_BORDER = (48, 56, 74)
TEXT_WHITE = (240, 244, 248)
TEXT_MUTED = (160, 172, 188)
ACCENT_BLUE = (52, 152, 219)
ACCENT_GREEN = (46, 204, 113)
ACCENT_GOLD = (241, 196, 15)
ACCENT_RED = (231, 76, 60)


def generate_sound(freq_list, duration=0.1, sample_rate=22050, wave_type='sine', noise_amp=0.0):
    """Generate synthesized wav sound without external audio files."""
    try:
        num_samples = int(duration * sample_rate)
        raw_data = bytearray()
        rng = random.Random(42)
        for i in range(num_samples):
            t = i / sample_rate
            val = 0.0
            for freq, amp in freq_list:
                envelope = math.exp(-4.0 * t / duration)  # decay envelope
                if wave_type == 'sine':
                    val += amp * envelope * math.sin(2.0 * math.pi * freq * t)
                elif wave_type == 'square':
                    s = 1.0 if math.sin(2.0 * math.pi * freq * t) > 0 else -1.0
                    val += amp * envelope * s

            if noise_amp > 0.0:
                noise_env = math.exp(-7.0 * t / duration)
                val += noise_amp * noise_env * rng.uniform(-1.0, 1.0)

            val = max(-1.0, min(1.0, val))
            sample = int(val * 32767)
            raw_data.extend(sample.to_bytes(2, byteorder='little', signed=True))

        buf = io.BytesIO()
        with wave.open(buf, 'wb') as wav_file:
            wav_file.setnchannels(1)
            wav_file.setsampwidth(2)
            wav_file.setframerate(sample_rate)
            wav_file.writeframes(raw_data)
        buf.seek(0)
        return pygame.mixer.Sound(buf)
    except Exception:
        return None


class SoundManager:
    def __init__(self):
        self.enabled = False
        try:
            if not pygame.mixer.get_init():
                pygame.mixer.init(frequency=22050, size=-16, channels=1, buffer=512)
            # Heavy armor footstep / boot thud
            self.move_sound = generate_sound([(145, 0.45), (90, 0.35)], duration=0.10, noise_amp=0.15)
            # Metallic sword clash + impact burst
            self.capture_sound = generate_sound(
                [(1320, 0.35), (1890, 0.30), (2640, 0.22), (160, 0.45)],
                duration=0.22,
                noise_amp=0.45,
            )
            # War horn / steel ring on check
            self.check_sound = generate_sound([(880, 0.4), (660, 0.35), (220, 0.45)], duration=0.24, noise_amp=0.08)
            # Hidden Queen ambush reveal fanfare
            self.reveal_sound = generate_sound([(523, 0.35), (659, 0.35), (784, 0.45), (1046, 0.55)], duration=0.40, noise_amp=0.10)
            self.game_over_sound = generate_sound([(440, 0.45), (330, 0.45), (220, 0.55)], duration=0.45)
            self.enabled = True
        except Exception:
            self.enabled = False

    def play_move(self):
        if self.enabled and self.move_sound:
            self.move_sound.play()

    def play_capture(self):
        if self.enabled and self.capture_sound:
            self.capture_sound.play()

    def play_check(self):
        if self.enabled and self.check_sound:
            self.check_sound.play()

    def play_reveal(self):
        if self.enabled and self.reveal_sound:
            self.reveal_sound.play()

    def play_game_over(self):
        if self.enabled and self.game_over_sound:
            self.game_over_sound.play()


class AssetManager:
    def __init__(self, images_dir: str = 'assets/images'):
        self.images_dir = images_dir
        self.piece_style = 'warriors'  # 'warriors', 'alt' (chesscom), or 'standard' (lichess)
        self.theme_name = 'battleground'
        self.cached_piece_images = {}
        self.cached_board_surface = None
        self.cached_shadow_surface = None
        self.square_size = 80
        self.sounds = SoundManager()

    def get_theme(self):
        return THEMES.get(self.theme_name, THEMES['battleground'])

    def set_theme(self, name: str):
        if name in THEMES:
            self.theme_name = name
            self.cached_board_surface = None

    def set_piece_style(self, style: str):
        if style in ['warriors', 'alt', 'standard']:
            self.piece_style = style
            self.cached_piece_images.clear()

    def get_shadow_surface(self, square_size: int) -> pygame.Surface:
        """Create a soft grounded shadow ellipse for warriors standing on tiles."""
        if self.cached_shadow_surface and self.cached_shadow_surface.get_width() == square_size:
            return self.cached_shadow_surface
        surf = pygame.Surface((square_size, square_size), pygame.SRCALPHA)
        w = int(square_size * 0.66)
        h = int(square_size * 0.22)
        x = (square_size - w) // 2
        y = square_size - h - max(2, int(square_size * 0.04))
        pygame.draw.ellipse(surf, (10, 10, 14, 115), (x, y, w, h))
        pygame.draw.ellipse(surf, (10, 10, 14, 70), (x - 3, y - 2, w + 6, h + 4))
        self.cached_shadow_surface = surf
        return surf

    def get_battleground_surface(self, square_size: int) -> pygame.Surface:
        """Render and cache a realistic weathered medieval stone battlefield 8x8 board."""
        board_px = square_size * 8
        if self.cached_board_surface and self.cached_board_surface.get_width() == board_px:
            return self.cached_board_surface

        theme = THEMES['battleground']
        board_surf = pygame.Surface((board_px, board_px))
        rng = random.Random(1337)

        for r in range(8):
            for c in range(8):
                is_light = (r + c) % 2 == 0
                base = theme['light'] if is_light else theme['dark']
                tile_x = c * square_size
                tile_y = r * square_size
                tile_rect = pygame.Rect(tile_x, tile_y, square_size, square_size)

                # Slight per-stone tint variation
                jitter = rng.randint(-7, 7)
                tile_col = tuple(max(0, min(255, ch + jitter)) for ch in base)
                pygame.draw.rect(board_surf, tile_col, tile_rect)

                # Stone grain speckles
                for _ in range(36):
                    sx = tile_x + rng.randint(2, square_size - 3)
                    sy = tile_y + rng.randint(2, square_size - 3)
                    delta = rng.randint(-18, 16)
                    speck = tuple(max(0, min(255, ch + delta)) for ch in tile_col)
                    sw = rng.randint(1, 3)
                    board_surf.fill(speck, (sx, sy, sw, rng.randint(1, 2)))

                # Occasional subtle stone battle crack
                if rng.random() < 0.35:
                    cx1 = tile_x + rng.randint(10, square_size - 10)
                    cy1 = tile_y + rng.randint(10, square_size - 10)
                    cx2 = cx1 + rng.randint(-16, 16)
                    cy2 = cy1 + rng.randint(-16, 16)
                    crack_col = tuple(max(0, ch - 28) for ch in tile_col)
                    pygame.draw.line(board_surf, crack_col, (cx1, cy1), (cx2, cy2), 1)

                # Chiseled bevel highlight (top/left) and shadow (bottom/right)
                hi_col = tuple(min(255, ch + 22) for ch in tile_col)
                lo_col = tuple(max(0, ch - 26) for ch in tile_col)
                pygame.draw.line(board_surf, hi_col, (tile_x, tile_y), (tile_x + square_size - 1, tile_y), 1)
                pygame.draw.line(board_surf, hi_col, (tile_x, tile_y), (tile_x, tile_y + square_size - 1), 1)
                pygame.draw.line(board_surf, lo_col, (tile_x, tile_y + square_size - 1), (tile_x + square_size - 1, tile_y + square_size - 1), 2)
                pygame.draw.line(board_surf, lo_col, (tile_x + square_size - 1, tile_y), (tile_x + square_size - 1, tile_y + square_size - 1), 2)

        self.cached_board_surface = board_surf
        return board_surf

    def load_piece_image(self, color: str, piece_type: str, square_size: int) -> pygame.Surface:
        """Load and cache a piece sprite."""
        cache_key = (color, piece_type, self.piece_style, square_size)
        if cache_key in self.cached_piece_images:
            return self.cached_piece_images[cache_key]

        if self.piece_style == 'warriors':
            suffix = "-warrior.png"
        elif self.piece_style == 'alt':
            suffix = "-alt.png"
        else:
            suffix = ".png"
        filename = f"{color}-{piece_type}{suffix}"
        filepath = os.path.join(self.images_dir, filename)

        if not os.path.exists(filepath):
            # Fallback to standard if alt/warrior doesn't exist
            filepath = os.path.join(self.images_dir, f"{color}-{piece_type}.png")

        if os.path.exists(filepath):
            try:
                img = pygame.image.load(filepath).convert_alpha()
                # Warriors stand tall on the tile; classic icons keep slightly wider margin
                pad = max(2, int(square_size * 0.02)) if self.piece_style == 'warriors' else max(4, int(square_size * 0.08))
                target_size = square_size - (pad * 2)
                img = pygame.transform.smoothscale(img, (target_size, target_size))
                self.cached_piece_images[cache_key] = img
                return img
            except Exception as e:
                print(f"Error loading {filepath}: {e}")

        # Fallback procedural surface if file is missing
        surf = pygame.Surface((square_size, square_size), pygame.SRCALPHA)
        color_rgb = (255, 255, 255) if color == 'white' else (40, 40, 40)
        pygame.draw.circle(surf, color_rgb, (square_size // 2, square_size // 2), square_size // 3)
        self.cached_piece_images[cache_key] = surf
        return surf
