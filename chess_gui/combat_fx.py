"""
Combat animations, warrior marching/charging physics, sword-slash VFX,
particle bursts, and camera shake for Hidden Queen Chess.
"""
import math
import random
from dataclasses import dataclass, field
from typing import List, Optional, Tuple
import pygame

from chess_engine.board import Move
from chess_engine.piece import Piece


def ease_out_cubic(t: float) -> float:
    t = max(0.0, min(1.0, t))
    return 1.0 - (1.0 - t) ** 3


def ease_in_out_quad(t: float) -> float:
    t = max(0.0, min(1.0, t))
    if t < 0.5:
        return 2.0 * t * t
    return 1.0 - (-2.0 * t + 2.0) ** 2 / 2.0


@dataclass
class Particle:
    x: float
    y: float
    vx: float
    vy: float
    life: float
    max_life: float
    size: float
    color: Tuple[int, int, int]
    gravity: float = 0.0
    drag: float = 0.96
    kind: str = "spark"  # 'spark', 'dust', 'ember', 'gold'


@dataclass
class Shockwave:
    x: float
    y: float
    max_radius: float
    life: float
    max_life: float
    color: Tuple[int, int, int]
    width: int = 4


@dataclass
class SlashEffect:
    x: float
    y: float
    angle: float
    radius: float
    life: float
    max_life: float
    color: Tuple[int, int, int]


@dataclass
class FloatingText:
    x: float
    y: float
    text: str
    color: Tuple[int, int, int]
    life: float
    max_life: float


@dataclass
class ActiveMoveAnimation:
    """Represents a live warrior march, cavalry leap, castling, or capture duel."""
    move: Move
    from_px: Tuple[float, float]
    to_px: Tuple[float, float]
    attacker_color: str
    attacker_type: str
    attacker_end_type: str
    captured_color: Optional[str] = None
    captured_type: Optional[str] = None
    captured_px: Optional[Tuple[float, float]] = None
    rook_from_px: Optional[Tuple[float, float]] = None
    rook_to_px: Optional[Tuple[float, float]] = None
    is_capture: bool = False
    is_reveal: bool = False
    is_knight: bool = False
    elapsed: float = 0.0
    duration: float = 0.36
    impact_triggered: bool = False
    reveal_triggered: bool = False
    step_dust_accum: float = 0.0

    @property
    def progress(self) -> float:
        return min(1.0, self.elapsed / max(0.001, self.duration))

    @property
    def finished(self) -> bool:
        return self.elapsed >= self.duration


class CombatFXManager:
    """Manages active move animations, particles, sword slashes, and screen shake."""

    def __init__(self):
        self.active_anim: Optional[ActiveMoveAnimation] = None
        self.particles: List[Particle] = []
        self.shockwaves: List[Shockwave] = []
        self.slashes: List[SlashEffect] = []
        self.floating_texts: List[FloatingText] = []
        self.shake_timer: float = 0.0
        self.shake_intensity: float = 0.0
        self.flash_alpha: float = 0.0
        self.flash_color: Tuple[int, int, int] = (255, 220, 140)

    @property
    def is_animating(self) -> bool:
        return self.active_anim is not None and not self.active_anim.finished

    def start_move_animation(
        self,
        move: Move,
        from_px: Tuple[float, float],
        to_px: Tuple[float, float],
        captured_px: Optional[Tuple[float, float]] = None,
        rook_from_px: Optional[Tuple[float, float]] = None,
        rook_to_px: Optional[Tuple[float, float]] = None,
    ):
        is_capture = move.captured_piece is not None or move.is_en_passant
        is_reveal = move.reveals_hidden_queen
        is_knight = (not is_reveal) and (move.piece.display_type == 'knight')

        # Choose duration based on drama
        if is_capture and is_reveal:
            duration = 0.72
        elif is_capture:
            duration = 0.56
        elif is_reveal:
            duration = 0.58
        elif is_knight:
            duration = 0.42
        else:
            duration = 0.34

        attacker_start_type = 'pawn' if is_reveal else move.piece.display_type
        attacker_end_type = move.promotion_choice if move.promotion_choice else move.piece.display_type
        if is_reveal:
            attacker_end_type = 'queen'

        captured_color = move.captured_piece.color if move.captured_piece else None
        captured_type = move.captured_piece.display_type if move.captured_piece else None

        self.active_anim = ActiveMoveAnimation(
            move=move,
            from_px=from_px,
            to_px=to_px,
            attacker_color=move.piece.color,
            attacker_type=attacker_start_type,
            attacker_end_type=attacker_end_type,
            captured_color=captured_color,
            captured_type=captured_type,
            captured_px=captured_px or to_px,
            rook_from_px=rook_from_px,
            rook_to_px=rook_to_px,
            is_capture=is_capture,
            is_reveal=is_reveal,
            is_knight=is_knight,
            duration=duration,
        )

    def clear(self):
        self.active_anim = None
        self.particles.clear()
        self.shockwaves.clear()
        self.slashes.clear()
        self.floating_texts.clear()
        self.shake_timer = 0.0
        self.shake_intensity = 0.0
        self.flash_alpha = 0.0

    def trigger_shake(self, intensity: float, duration: float = 0.25):
        self.shake_intensity = max(self.shake_intensity, intensity)
        self.shake_timer = max(self.shake_timer, duration)

    def get_shake_offset(self) -> Tuple[int, int]:
        if self.shake_timer <= 0 or self.shake_intensity <= 0.2:
            return (0, 0)
        ox = int(random.uniform(-self.shake_intensity, self.shake_intensity))
        oy = int(random.uniform(-self.shake_intensity, self.shake_intensity))
        return (ox, oy)

    def spawn_dust(self, x: float, y: float, count: int = 4):
        for _ in range(count):
            self.particles.append(
                Particle(
                    x=x + random.uniform(-10, 10),
                    y=y + random.uniform(14, 28),
                    vx=random.uniform(-28, 28),
                    vy=random.uniform(-25, -5),
                    life=random.uniform(0.25, 0.45),
                    max_life=0.45,
                    size=random.uniform(3, 6),
                    color=(175, 165, 148),
                    gravity=-10.0,
                    drag=0.92,
                    kind="dust",
                )
            )

    def spawn_clash_burst(self, x: float, y: float, attacker_color: str, is_ambush: bool = False):
        # Metallic sparks + crimson/gold embers
        for _ in range(28):
            angle = random.uniform(0, math.tau)
            speed = random.uniform(70, 240)
            color = random.choice([
                (255, 235, 150),
                (255, 180, 60),
                (255, 110, 50) if attacker_color == 'black' else (220, 240, 255),
                (255, 255, 255),
            ])
            self.particles.append(
                Particle(
                    x=x,
                    y=y - 4,
                    vx=math.cos(angle) * speed,
                    vy=math.sin(angle) * speed - 30,
                    life=random.uniform(0.25, 0.55),
                    max_life=0.55,
                    size=random.uniform(2.5, 5.5),
                    color=color,
                    gravity=340.0,
                    drag=0.94,
                    kind="spark",
                )
            )

        # Smoke / ash puffs
        for _ in range(10):
            self.particles.append(
                Particle(
                    x=x + random.uniform(-16, 16),
                    y=y + random.uniform(-8, 20),
                    vx=random.uniform(-35, 35),
                    vy=random.uniform(-55, -15),
                    life=random.uniform(0.4, 0.7),
                    max_life=0.7,
                    size=random.uniform(7, 13),
                    color=(95, 90, 95),
                    gravity=-20.0,
                    drag=0.93,
                    kind="dust",
                )
            )

        # Crossed sword-slash arcs
        slash_col = (255, 215, 90) if is_ambush else (245, 248, 255)
        self.slashes.append(SlashEffect(x, y, random.uniform(-0.8, -0.2), 46, 0.24, 0.24, slash_col))
        self.slashes.append(SlashEffect(x, y, random.uniform(0.4, 1.0), 40, 0.24, 0.24, (255, 130, 70)))

        self.shockwaves.append(Shockwave(x, y, 62, 0.32, 0.32, slash_col, width=4))
        self.trigger_shake(7.5 if is_ambush else 5.5, 0.26)
        self.flash_alpha = 95.0
        self.flash_color = (255, 215, 100) if is_ambush else (255, 240, 210)

        callout = "AMBUSH!" if is_ambush else random.choice(["CLASH!", "STRIKE!", "SLAIN!"])
        self.floating_texts.append(
            FloatingText(x, y - 28, callout, (255, 215, 80) if is_ambush else (255, 235, 190), 0.75, 0.75)
        )

    def spawn_reveal_burst(self, x: float, y: float):
        for _ in range(30):
            angle = random.uniform(0, math.tau)
            speed = random.uniform(55, 190)
            self.particles.append(
                Particle(
                    x=x,
                    y=y,
                    vx=math.cos(angle) * speed,
                    vy=math.sin(angle) * speed - 20,
                    life=random.uniform(0.35, 0.65),
                    max_life=0.65,
                    size=random.uniform(3, 6),
                    color=random.choice([(255, 215, 60), (255, 245, 160), (245, 175, 40)]),
                    gravity=120.0,
                    drag=0.95,
                    kind="gold",
                )
            )
        self.shockwaves.append(Shockwave(x, y, 76, 0.42, 0.42, (255, 215, 60), width=5))
        self.trigger_shake(5.0, 0.22)
        self.floating_texts.append(FloatingText(x, y - 34, "HIDDEN QUEEN!", (255, 215, 60), 0.9, 0.9))

    def update(self, dt: float) -> Optional[Move]:
        """Advance animations and particles. Returns completed Move on the frame it finishes."""
        completed_move: Optional[Move] = None

        if self.active_anim is not None:
            anim = self.active_anim
            anim.elapsed += dt
            p = anim.progress

            # Footstep / hoof dust while charging
            anim.step_dust_accum += dt
            if anim.step_dust_accum >= 0.065 and p < 0.85:
                anim.step_dust_accum = 0.0
                ax, ay, _, _ = self.get_attacker_transform()
                self.spawn_dust(ax, ay, count=2)

            # Trigger combat clash impact at strike point
            if anim.is_capture and not anim.impact_triggered and p >= 0.52:
                anim.impact_triggered = True
                cx, cy = anim.captured_px or anim.to_px
                self.spawn_clash_burst(cx, cy, anim.attacker_color, is_ambush=anim.is_reveal)

            # Trigger standalone Hidden Queen reveal burst if not already triggered by capture
            if anim.is_reveal and not anim.reveal_triggered and p >= (0.52 if anim.is_capture else 0.62):
                anim.reveal_triggered = True
                if not anim.is_capture:
                    self.spawn_reveal_burst(anim.to_px[0], anim.to_px[1])

            if anim.finished:
                completed_move = anim.move
                self.active_anim = None

        # Update particles
        alive_particles: List[Particle] = []
        for pt in self.particles:
            pt.life -= dt
            if pt.life <= 0:
                continue
            pt.vy += pt.gravity * dt
            pt.vx *= pt.drag
            pt.vy *= pt.drag
            pt.x += pt.vx * dt
            pt.y += pt.vy * dt
            alive_particles.append(pt)
        self.particles = alive_particles

        # Update shockwaves
        self.shockwaves = [sw for sw in self.shockwaves if self._tick_life(sw, dt)]
        self.slashes = [sl for sl in self.slashes if self._tick_life(sl, dt)]

        # Update floating texts
        alive_texts: List[FloatingText] = []
        for ft in self.floating_texts:
            ft.life -= dt
            if ft.life > 0:
                ft.y -= 28.0 * dt
                alive_texts.append(ft)
        self.floating_texts = alive_texts

        # Update shake & flash
        if self.shake_timer > 0:
            self.shake_timer = max(0.0, self.shake_timer - dt)
            self.shake_intensity *= 0.88
        else:
            self.shake_intensity = 0.0

        if self.flash_alpha > 0:
            self.flash_alpha = max(0.0, self.flash_alpha - dt * 380.0)

        return completed_move

    @staticmethod
    def _tick_life(item, dt: float) -> bool:
        item.life -= dt
        return item.life > 0

    def get_attacker_transform(self) -> Tuple[float, float, float, float]:
        """Returns (center_x, center_y, scale, tilt_deg) for the currently animating attacker."""
        anim = self.active_anim
        if anim is None:
            return (0.0, 0.0, 1.0, 0.0)

        p = anim.progress
        fx, fy = anim.from_px
        tx, ty = anim.to_px
        dx = tx - fx
        dir_sign = 1.0 if dx >= 0 else -1.0

        if anim.is_capture:
            # Phase 1 (0..0.46): Charge to melee range (82% of distance)
            # Phase 2 (0.46..0.60): Lunge strike onto target square
            # Phase 3 (0.60..1.0): Settle victoriously
            if p < 0.46:
                t = ease_out_cubic(p / 0.46)
                cx = fx + dx * 0.82 * t
                cy = fy + (ty - fy) * 0.82 * t - abs(math.sin(p * math.pi * 6.0)) * 5.0
                scale = 1.0 + 0.08 * t
                tilt = -8.0 * dir_sign * t
            elif p < 0.62:
                t = ease_out_cubic((p - 0.46) / 0.16)
                cx = fx + dx * (0.82 + 0.18 * t)
                cy = fy + (ty - fy) * (0.82 + 0.18 * t) - math.sin(t * math.pi) * 9.0
                scale = 1.08 + 0.10 * math.sin(t * math.pi)
                tilt = 12.0 * dir_sign * math.sin(t * math.pi)
            else:
                t = ease_out_cubic((p - 0.62) / 0.38)
                cx, cy = tx, ty - math.sin(t * math.pi) * 4.0
                scale = 1.08 - 0.08 * t
                tilt = 0.0
            return (cx, cy, scale, tilt)

        # Non-capture march / cavalry leap
        t = ease_in_out_quad(p)
        cx = fx + dx * t
        cy = fy + (ty - fy) * t
        if anim.is_knight:
            # Dramatic cavalry jump arc
            arc = math.sin(t * math.pi) * 26.0
            cy -= arc
            scale = 1.0 + 0.15 * math.sin(t * math.pi)
            tilt = -10.0 * dir_sign * math.cos(t * math.pi)
        else:
            # Marching stride bob
            stride = abs(math.sin(t * math.pi * 3.0)) * 4.5
            cy -= stride
            scale = 1.0 + 0.05 * math.sin(t * math.pi)
            tilt = -5.0 * dir_sign * math.sin(t * math.pi)
        return (cx, cy, scale, tilt)

    def get_defender_transform(self) -> Tuple[float, float, float, int]:
        """Returns (center_x, center_y, tilt_deg, alpha) for captured defender during clash."""
        anim = self.active_anim
        if anim is None or not anim.is_capture:
            return (0.0, 0.0, 0.0, 0)
        p = anim.progress
        dx, dy = anim.captured_px or anim.to_px
        push_dir = 1.0 if (anim.to_px[0] - anim.from_px[0]) >= 0 else -1.0

        if p < 0.50:
            # Bracing tremor before impact
            jitter = math.sin(p * 60.0) * 1.5 if p > 0.32 else 0.0
            return (dx + jitter, dy, 0.0, 255)
        else:
            # Knocked back and fading out
            t = ease_out_cubic((p - 0.50) / 0.50)
            cx = dx + push_dir * 16.0 * t
            cy = dy - math.sin(t * math.pi) * 8.0 + 6.0 * t
            tilt = -26.0 * push_dir * t
            alpha = max(0, int(255 * (1.0 - t)))
            return (cx, cy, tilt, alpha)

    def get_rook_castle_pos(self) -> Optional[Tuple[float, float]]:
        anim = self.active_anim
        if anim is None or not anim.rook_from_px or not anim.rook_to_px:
            return None
        t = ease_in_out_quad(anim.progress)
        rx = anim.rook_from_px[0] + (anim.rook_to_px[0] - anim.rook_from_px[0]) * t
        ry = anim.rook_from_px[1] + (anim.rook_to_px[1] - anim.rook_from_px[1]) * t - abs(math.sin(t * math.pi * 3.0)) * 4.0
        return (rx, ry)

    def draw_vfx(self, surface: pygame.Surface, font: pygame.font.Font):
        """Draw shockwaves, sword slashes, particles, and floating combat callouts."""
        # Shockwaves
        for sw in self.shockwaves:
            t = 1.0 - (sw.life / sw.max_life)
            radius = max(4, int(sw.max_radius * ease_out_cubic(t)))
            alpha = max(0, int(220 * (sw.life / sw.max_life)))
            w = max(1, int(sw.width * (sw.life / sw.max_life)))
            surf = pygame.Surface((radius * 2 + 12, radius * 2 + 12), pygame.SRCALPHA)
            pygame.draw.circle(surf, (*sw.color, alpha), (radius + 6, radius + 6), radius, width=w)
            surface.blit(surf, (sw.x - radius - 6, sw.y - radius - 6))

        # Sword Slash Arcs
        for sl in self.slashes:
            t = sl.life / sl.max_life
            alpha = max(0, int(255 * t))
            size = int(sl.radius * 2 + 20)
            surf = pygame.Surface((size, size), pygame.SRCALPHA)
            cx = cy = size // 2
            # Draw glowing tapered crescent slash
            pts_outer = []
            pts_inner = []
            steps = 10
            span = 1.9
            for i in range(steps + 1):
                a = sl.angle - span / 2 + span * (i / steps)
                thickness = math.sin((i / steps) * math.pi) * (8.0 * t + 2.0)
                r_out = sl.radius
                r_in = sl.radius - thickness
                pts_outer.append((cx + math.cos(a) * r_out, cy + math.sin(a) * r_out))
                pts_inner.append((cx + math.cos(a) * r_in, cy + math.sin(a) * r_in))
            poly = pts_outer + list(reversed(pts_inner))
            if len(poly) >= 3:
                pygame.draw.polygon(surf, (*sl.color, alpha), poly)
            surface.blit(surf, (sl.x - cx, sl.y - cy))

        # Particles
        for pt in self.particles:
            alpha = max(0, min(255, int(255 * (pt.life / pt.max_life))))
            r = max(1, int(pt.size * (0.5 + 0.5 * (pt.life / pt.max_life))))
            surf = pygame.Surface((r * 2 + 4, r * 2 + 4), pygame.SRCALPHA)
            if pt.kind == "dust":
                pygame.draw.circle(surf, (*pt.color, int(alpha * 0.55)), (r + 2, r + 2), r)
            else:
                pygame.draw.circle(surf, (*pt.color, alpha), (r + 2, r + 2), r)
                # Core bright center for sparks
                pygame.draw.circle(surf, (255, 255, 255, alpha), (r + 2, r + 2), max(1, r // 2))
            surface.blit(surf, (pt.x - r - 2, pt.y - r - 2))

        # Screen flash on clash
        if self.flash_alpha > 1.0:
            flash_surf = pygame.Surface(surface.get_size(), pygame.SRCALPHA)
            flash_surf.fill((*self.flash_color, int(self.flash_alpha)))
            surface.blit(flash_surf, (0, 0))

        # Floating Combat Callouts
        for ft in self.floating_texts:
            alpha = max(0, min(255, int(255 * (ft.life / ft.max_life))))
            shadow_surf = font.render(ft.text, True, (15, 15, 20))
            txt_surf = font.render(ft.text, True, ft.color)
            shadow_surf.set_alpha(alpha)
            txt_surf.set_alpha(alpha)
            rect = txt_surf.get_rect(center=(int(ft.x), int(ft.y)))
            surface.blit(shadow_surf, (rect.x + 2, rect.y + 2))
            surface.blit(txt_surf, rect)
