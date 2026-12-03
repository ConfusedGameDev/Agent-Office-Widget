"""Termi's animation clips (PRD §8). Run after build_rig.py.

Each clip is one Action named exactly as in the PRD, fake user on, 24 fps, in place (no root
motion; only `hips` moves up/down). Every key sets every bone, so clips never depend on each other,
and looping clips repeat their first key at the end.

Rotation conventions (measured on the rig, see build_rig.py):
  limbs (point down): rotation X < 0 swings forwards;   arms: rotation Z > 0 lifts R outwards, Z < 0 lifts L.
  spine/neck/head (point up): rotation X > 0 leans forwards; Z turns/tilts.
"""
import bpy

FPS = 24
RIG = "SK_Termi_Rig"
DEFORM = [
    "hips", "spine", "chest", "neck", "head", "antenna",
    "shoulder.L", "upper_arm.L", "forearm.L", "hand.L", "thigh.L", "shin.L", "foot.L",
    "shoulder.R", "upper_arm.R", "forearm.R", "hand.R", "thigh.R", "shin.R", "foot.R",
]


def P(*parts, **bones):
    """Merge poses left to right. Bones: name=(x, y, z) degrees; `hips_z` = hips lift in metres."""
    out = {}
    for p in parts:
        out.update(p)
    for k, v in bones.items():
        out[k.replace("_L", ".L").replace("_R", ".R") if k != "hips_z" else k] = v
    return out


def arms(ua=(0, 0, 0), fa=(0, 0, 0), hand=(0, 0, 0), side="LR"):
    """Same arm pose on one or both sides; Z mirrored for the left side."""
    out = {}
    for s in side:
        m = -1 if s == "L" else 1
        out[f"upper_arm.{s}"] = (ua[0], ua[1] * m, ua[2] * m)
        out[f"forearm.{s}"] = (fa[0], fa[1] * m, fa[2] * m)
        out[f"hand.{s}"] = (hand[0], hand[1] * m, hand[2] * m)
    return out


STAND = {}
SIT = P(
    {"thigh.L": (-90, 0, 0), "thigh.R": (-90, 0, 0), "shin.L": (90, 0, 0), "shin.R": (90, 0, 0), "hips_z": 0.03},
    arms((-20, 0, 4), (-45, 0, 0)),
)
SIT_HANDS_ON_DESK = P(SIT, arms((-35, 0, 6), (-70, 0, 0)))
# Arms are shorter than the head is wide: overhead poses must swing outwards to clear the CRT. Past horizontal, X flips the Z sense: Z < 0 is outwards.
RAISED_R = arms((-165, 0, -38), (-10, 0, 0), side="R")
# Right hand up at the side of the head (the receptionist's headset ear cup).
# Mug at the mouth (below the screen), found by the same grid search.
SIP_R = arms((-120, 0, 60), (-10, 0, 0), side="R")
# Hand at the side of the head: the arms are too short to reach the top of the CRT.
SCRATCH_R = arms((-150, 0, -10), (-40, 0, 0), side="R")
PHONE_R = arms((-150, 0, -10), (-40, 0, 0), side="R")  # hand on the ear cup (found by a grid search on the rig)

CLIPS = {
    # name: (loop, [(frame, pose), ...])
    "idle_stand": (True, [
        (0, P(STAND, spine=(0, 0, 0), antenna=(0, 0, 0))),
        (24, P(STAND, spine=(2.5, 0, 0), neck=(-2, 0, 0), antenna=(0, 0, 6), **{"upper_arm.L": (3, 0, -2), "upper_arm.R": (3, 0, 2)})),
        (48, P(STAND, spine=(0, 0, 0), antenna=(0, 0, 0))),
    ]),
    "walk": (True, [
        (0, P(arms((18, 0, 3), side="R"), arms((-18, 0, 3), side="L"),
              {"thigh.L": (-25, 0, 0), "thigh.R": (22, 0, 0), "shin.L": (5, 0, 0), "shin.R": (20, 0, 0)},
              spine=(4, 0, 3), hips=(0, 0, -4), antenna=(-8, 0, 0))),
        (6, P(arms((0, 0, 3)), {"thigh.L": (-5, 0, 0), "thigh.R": (0, 0, 0), "shin.L": (0, 0, 0), "shin.R": (35, 0, 0)},
              spine=(4, 0, 0), hips_z=0.015, antenna=(6, 0, 0))),
        (12, P(arms((-18, 0, 3), side="R"), arms((18, 0, 3), side="L"),
               {"thigh.L": (22, 0, 0), "thigh.R": (-25, 0, 0), "shin.L": (20, 0, 0), "shin.R": (5, 0, 0)},
               spine=(4, 0, -3), hips=(0, 0, 4), antenna=(-8, 0, 0))),
        (18, P(arms((0, 0, 3)), {"thigh.L": (0, 0, 0), "thigh.R": (-5, 0, 0), "shin.L": (35, 0, 0), "shin.R": (0, 0, 0)},
               spine=(4, 0, 0), hips_z=0.015, antenna=(6, 0, 0))),
        (24, None),  # = frame 0
    ]),
    "sit_down": (False, [(0, STAND), (8, P(SIT, spine=(12, 0, 0), hips_z=0.06)), (19, SIT)]),
    "stand_up": (False, [(0, SIT), (9, P(SIT, spine=(14, 0, 0), hips_z=0.06)), (19, STAND)]),
    "sit_idle": (True, [
        (0, SIT),
        (24, P(SIT, spine=(3, 0, 0), head=(0, 0, 10), antenna=(0, 0, 5))),
        (48, P(SIT, spine=(1, 0, 0), head=(-3, 0, -6), antenna=(0, 0, -4))),
        (72, None),
    ]),
    "sit_think": (True, [
        (0, P(SIT, arms((-55, 0, 18), (-135, 0, 0), side="R"), head=(-6, 0, 8), spine=(4, 0, 0))),
        (24, P(SIT, arms((-55, 0, 18), (-140, 0, 0), side="R"), head=(-9, 0, 12), spine=(5, 0, 0), antenna=(0, 0, 8))),
        (48, None),
    ]),
    "sit_type": (True, [
        (f, P(SIT_HANDS_ON_DESK, spine=(8, 0, 0), head=(4, 0, 0),
              **{"hand.L": (-14 if i % 2 else 6, 0, 0), "hand.R": (6 if i % 2 else -14, 0, 0),
                 "forearm.L": (-70 - (4 if i % 2 else 0), 0, 0), "forearm.R": (-70 - (0 if i % 2 else 4), 0, 0)}))
        for i, f in enumerate(range(0, 24, 3))
    ] + [(24, None)]),
    "sit_type_fast": (True, [
        (f, P(SIT_HANDS_ON_DESK, spine=(12, 0, 0), head=(8, 0, 0), antenna=(4 if i % 2 else -4, 0, 0),
              **{"hand.L": (-18 if i % 2 else 8, 0, 0), "hand.R": (8 if i % 2 else -18, 0, 0)}))
        for i, f in enumerate(range(0, 14, 2))
    ] + [(14, None)]),
    "sit_read": (True, [
        (0, P(SIT, arms((-50, 0, 10), (-55, 0, 0)), head=(12, 0, -8), spine=(6, 0, 0))),
        (36, P(SIT, arms((-50, 0, 10), (-58, 0, 0)), head=(12, 0, 8), spine=(6, 0, 0))),
        (72, None),
    ]),
    "raise_hand_start": (False, [(0, SIT), (10, P(SIT, RAISED_R, spine=(-4, 0, 4), head=(-6, 0, 0)))]),
    "raise_hand_loop": (True, [
        (0, P(SIT, RAISED_R, spine=(-4, 0, 4), head=(-6, 0, 0))),
        (18, P(SIT, arms((-160, 0, -50), (-20, 0, 0), side="R"), spine=(-4, 0, 7), head=(-6, 0, 5), antenna=(0, 0, 8))),
        (36, None),
    ]),
    "dance_a": (True, [
        (0, P(arms((-150, 0, -40), (-30, 0, 0), side="L"), arms((-20, 0, 25), side="R"), spine=(0, 0, 10), head=(0, 0, -10), antenna=(0, 0, -12))),
        (6, P(arms((-90, 0, 40), side="LR"), spine=(0, 0, 0), hips_z=0.04, **{"thigh.L": (-20, 0, 0), "shin.L": (30, 0, 0)})),
        (12, P(arms((-150, 0, -40), (-30, 0, 0), side="R"), arms((-20, 0, 25), side="L"), spine=(0, 0, -10), head=(0, 0, 10), antenna=(0, 0, 12))),
        (18, P(arms((-90, 0, 40), side="LR"), spine=(0, 0, 0), hips_z=0.04, **{"thigh.R": (-20, 0, 0), "shin.R": (30, 0, 0)})),
        (24, P(arms((-150, 0, -40), (-30, 0, 0), side="L"), arms((-20, 0, 25), side="R"), spine=(0, 0, 10), head=(0, 0, -10), antenna=(0, 0, -12))),
        (30, P(arms((-165, 0, -40), side="LR"), hips_z=0.05, spine=(-5, 0, 0))),
        (36, P(arms((-150, 0, -40), (-30, 0, 0), side="R"), arms((-20, 0, 25), side="L"), spine=(0, 0, -10), head=(0, 0, 10), antenna=(0, 0, 12))),
        (42, P(arms((-165, 0, -40), side="LR"), hips_z=0.05, spine=(-5, 0, 0))),
        (48, None),
    ]),
    # Staff (PRD §6.1). Receptionist: on the phone (hand to the headset, nodding as she talks) and
    # looking up when an escalated agent rings the bell.
    "sit_phone": (True, [
        (0, P(SIT_HANDS_ON_DESK, PHONE_R, head=(-4, 0, -8), spine=(3, 0, 0))),
        (12, P(SIT_HANDS_ON_DESK, PHONE_R, head=(2, 0, -10), spine=(4, 0, 0), antenna=(0, 0, 6))),
        (24, P(SIT_HANDS_ON_DESK, PHONE_R, head=(-5, 0, -6), spine=(3, 0, 0))),
        (40, P(SIT_HANDS_ON_DESK, PHONE_R, head=(3, 0, -12), spine=(4, 0, 0), antenna=(0, 0, -5))),
        (56, P(SIT_HANDS_ON_DESK, PHONE_R, head=(-3, 0, -8), spine=(3, 0, 0))),
        (72, None),
    ]),
    "sit_look_up": (True, [
        (0, P(SIT, head=(-16, 0, 0), spine=(-5, 0, 0), antenna=(-6, 0, 0))),
        (18, P(SIT, head=(-18, 0, 5), spine=(-6, 0, 0), antenna=(4, 0, 6))),
        (36, P(SIT, head=(-16, 0, -4), spine=(-5, 0, 0), antenna=(-4, 0, -6))),
        (48, None),
    ]),
    # M6: the rest of PRD §8.
    "walk_briefcase": (True, [
        (0, P(arms((0, 0, 9), (-8, 0, 0), side="R"), arms((-18, 0, 3), side="L"),
              {"thigh.L": (-25, 0, 0), "thigh.R": (22, 0, 0), "shin.L": (5, 0, 0), "shin.R": (20, 0, 0)},
              spine=(4, 0, 3), hips=(0, 0, -4), antenna=(-8, 0, 0))),
        (6, P(arms((0, 0, 10), (-8, 0, 0), side="R"), arms((0, 0, 3), side="L"),
              {"thigh.L": (-5, 0, 0), "shin.R": (35, 0, 0)}, spine=(4, 0, 0), hips_z=0.015, antenna=(6, 0, 0))),
        (12, P(arms((0, 0, 9), (-8, 0, 0), side="R"), arms((18, 0, 3), side="L"),
               {"thigh.L": (22, 0, 0), "thigh.R": (-25, 0, 0), "shin.L": (20, 0, 0), "shin.R": (5, 0, 0)},
               spine=(4, 0, -3), hips=(0, 0, 4), antenna=(-8, 0, 0))),
        (18, P(arms((0, 0, 10), (-8, 0, 0), side="R"), arms((0, 0, 3), side="L"),
               {"thigh.R": (-5, 0, 0), "shin.L": (35, 0, 0)}, spine=(4, 0, 0), hips_z=0.015, antenna=(6, 0, 0))),
        (24, None),
    ]),
    "sit_sip_coffee": (False, [
        (0, P(SIT_HANDS_ON_DESK)),
        (12, P(SIT_HANDS_ON_DESK, SIP_R, head=(-6, 0, 0))),
        (30, P(SIT_HANDS_ON_DESK, SIP_R, head=(-10, 0, 0), antenna=(0, 0, 6))),
        (48, P(SIT_HANDS_ON_DESK)),
    ]),
    "sit_sleep": (True, [
        (0, P(SIT, arms((-10, 0, 6), (-30, 0, 0)), spine=(10, 0, 0), neck=(8, 0, 0), head=(22, 0, 10), antenna=(14, 0, 8))),
        (36, P(SIT, arms((-10, 0, 6), (-30, 0, 0)), spine=(13, 0, 0), neck=(10, 0, 0), head=(26, 0, 12), antenna=(18, 0, 10))),
        (72, None),
    ]),
    "sit_point": (False, [
        (0, P(SIT_HANDS_ON_DESK)),
        (6, P(SIT_HANDS_ON_DESK, arms((-85, 0, 30), (-8, 0, 0), side="R"), spine=(4, 0, -6), head=(0, 0, -12))),
        (18, P(SIT_HANDS_ON_DESK, arms((-88, 0, 34), (-4, 0, 0), side="R"), spine=(4, 0, -6), head=(0, 0, -14))),
        (24, P(SIT_HANDS_ON_DESK)),
    ]),
    "sit_head_scratch": (False, [
        (0, P(SIT)),
        (8, P(SIT, SCRATCH_R, head=(4, 0, -10))),
        (14, P(SIT, arms((-150, 0, -10), (-55, 0, 0), side="R"), head=(4, 0, -12))),
        (20, P(SIT, SCRATCH_R, head=(4, 0, -10))),
        (26, P(SIT, arms((-150, 0, -10), (-55, 0, 0), side="R"), head=(4, 0, -12))),
        (36, P(SIT)),
    ]),
    "wave_urgent": (True, [
        (0, P(arms((-165, 0, -38), (-10, 0, 0), side="R"), hips_z=0.0, head=(-8, 0, 0))),
        (6, P(arms((-160, 0, -65), (-30, 0, 0), side="R"), hips_z=0.03, head=(-8, 0, 6), antenna=(0, 0, 10))),
        (12, P(arms((-165, 0, -38), (-10, 0, 0), side="R"), hips_z=0.0, head=(-8, 0, 0))),
        (18, P(arms((-160, 0, -15), (-30, 0, 0), side="R"), hips_z=0.03, head=(-8, 0, -6), antenna=(0, 0, -10))),
        (24, None),
    ]),
    "ring_bell": (False, [
        (0, STAND),
        (8, P(arms((-150, 0, -12), (-20, 0, 0), side="R"), spine=(-3, 0, 0), head=(-6, 0, 0))),
        (12, P(arms((-100, 0, 10), (-5, 0, 0), side="R"), spine=(6, 0, 0), head=(6, 0, 0), antenna=(10, 0, 0))),
        (16, P(arms((-105, 0, 10), (-8, 0, 0), side="R"), spine=(4, 0, 0), head=(4, 0, 0), antenna=(-6, 0, 0))),
        (24, STAND),
    ]),
    "dance_b": (True, [
        (0, P(arms((-70, 0, 20), (-90, 0, 0), side="L"), arms((-20, 0, 10), (-90, 0, 0), side="R"), hips=(0, 0, 10), spine=(0, 0, -8), hips_z=0.0,
              **{"thigh.L": (-15, 0, 0), "shin.L": (25, 0, 0)})),
        (12, P(arms((-20, 0, 10), (-90, 0, 0), side="L"), arms((-70, 0, 20), (-90, 0, 0), side="R"), hips=(0, 0, -10), spine=(0, 0, 8), hips_z=0.0,
               **{"thigh.R": (-15, 0, 0), "shin.R": (25, 0, 0)})),
        (24, P(arms((-70, 0, 20), (-90, 0, 0), side="L"), arms((-20, 0, 10), (-90, 0, 0), side="R"), hips=(0, 0, 10), spine=(0, 0, -8), hips_z=0.0,
               **{"thigh.L": (-15, 0, 0), "shin.L": (25, 0, 0)})),
        (30, P(arms((-160, 0, -40), side="LR"), hips_z=0.04, head=(-8, 0, 0))),
        (36, P(arms((-20, 0, 10), (-90, 0, 0), side="L"), arms((-70, 0, 20), (-90, 0, 0), side="R"), hips=(0, 0, -10), spine=(0, 0, 8),
               **{"thigh.R": (-15, 0, 0), "shin.R": (25, 0, 0)})),
        (42, P(arms((-160, 0, -40), side="LR"), hips_z=0.04, head=(-8, 0, 0))),
        (48, None),
    ]),
    "nod_ack": (False, [
        (0, P(SIT)),
        (5, P(SIT, neck=(6, 0, 0), head=(16, 0, 0), antenna=(-10, 0, 0))),
        (10, P(SIT, head=(-2, 0, 0), antenna=(8, 0, 0))),
        (14, P(SIT, neck=(4, 0, 0), head=(10, 0, 0))),
        (19, P(SIT)),
    ]),
    "stretch": (False, [
        (0, STAND),
        (12, P(arms((-170, 0, -20), (0, 0, 0)), spine=(-10, 0, 0), head=(-14, 0, 0), hips_z=0.02, antenna=(-10, 0, 0))),
        (24, P(arms((-175, 0, -28), (0, 0, 0)), spine=(-12, 0, 6), head=(-16, 0, 4), hips_z=0.02, antenna=(-6, 0, 8))),
        (36, STAND),
    ]),
    "fist_pump": (False, [
        (0, STAND),
        (6, P(arms((-160, 0, -38), (-20, 0, 0), side="R"), hips_z=0.03, head=(-8, 0, 0))),
        (12, P(arms((-120, 0, -40), (-100, 0, 0), side="R"), head=(-4, 0, 0))),
        (18, P(arms((-160, 0, -38), (-20, 0, 0), side="R"), hips_z=0.03, head=(-8, 0, 0))),
        (24, P(arms((-120, 0, -40), (-100, 0, 0), side="R"), head=(-4, 0, 0))),
        (36, STAND),
    ]),
}


def key_pose(arm, pose, frame):
    import math

    for name in DEFORM:
        pb = arm.pose.bones[name]
        rx, ry, rz = pose.get(name, (0, 0, 0))
        pb.rotation_euler = (math.radians(rx), math.radians(ry), math.radians(rz))
        pb.keyframe_insert("rotation_euler", frame=frame, group=name)
    hips = arm.pose.bones["hips"]
    hips.location = (0, 0, 0)
    # Bone-local Y is world Z for the upright hips bone.
    hips.location.y = pose.get("hips_z", 0.0)
    hips.keyframe_insert("location", frame=frame, group="hips")


def build():
    arm = bpy.data.objects[RIG]
    bpy.context.scene.render.fps = FPS
    arm.animation_data_create()
    for name, (loop, keys) in CLIPS.items():
        old = bpy.data.actions.get(name)
        if old:
            bpy.data.actions.remove(old)
        act = bpy.data.actions.new(name)
        act.use_fake_user = True
        arm.animation_data.action = act
        first = keys[0][1]
        for frame, pose in keys:
            key_pose(arm, first if pose is None else pose, frame)
        end = keys[-1][0]
        act.use_frame_range = True
        act.frame_start = 0
        act.frame_end = end
        act.use_cyclic = loop
        act["loop"] = loop
    arm.animation_data.action = bpy.data.actions["idle_stand"]
    for pb in arm.pose.bones:
        pb.rotation_euler = (0, 0, 0)
        pb.location = (0, 0, 0)
    return [(n, bpy.data.actions[n].frame_end / FPS, l) for n, (l, _k) in CLIPS.items()]


for name, secs, loop in build():
    print(f"{name:18s} {secs:5.2f}s {'loop' if loop else ''}")
