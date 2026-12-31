# -*- coding: utf-8 -*-
# Plant Builder 2D - builds a screen (visualization) in the CODESYS project that is open.
# Run it inside CODESYS: Tools > Scripting > Execute Script File..., or let Plant Builder start CODESYS with it.
# It reads the job Plant Builder wrote next to this file (PlantBuilder_job.json): the screen, the pictures (PNG)
# and the variables. Uses CODESYS's documented script driver for visualizations (CODESYS Visualization 4.x).
# Only Plant Builder's own objects (PB_..., PlantHMI) are replaced. Nothing goes online, nothing is saved.
# Keep this file ASCII (IronPython 2.7 inside CODESYS).
from __future__ import print_function
import os, sys, json, io

HERE = os.path.dirname(os.path.abspath(__file__)) if '__file__' in globals() else os.path.join(os.path.expanduser('~'), 'Documents', 'Plant Builder', 'CODESYS')
JOB = os.path.join(HERE, 'PlantBuilder_job.json')
LOG = os.path.join(HERE, 'PlantBuilder_log.txt')
lines = []


def log(s):
    s = u'%s' % s
    lines.append(s)
    print(s)


def save_log():
    try:
        with io.open(LOG, 'w', encoding='utf-8') as f:
            f.write(u'\n'.join(lines))
    except Exception:
        pass


def text(x):
    try:
        return unicode(x)
    except Exception:
        return str(x)


problems = []


def problem(s):
    problems.append(s)
    log('PROBLEM ' + s)


def color(c, a=255):
    import clr
    clr.AddReference('System.Drawing')
    import System.Drawing as SD
    c = c.lstrip('#')
    return SD.Color.FromArgb(a, int(c[0:2], 16), int(c[2:4], 16), int(c[4:6], 16))


# ---------- fast path: all shapes and pictures in one transaction, through CODESYS's element creators ----------
# (the technique of codesys-mcp-toolkit, MIT License, Copyright (c) 2025 CODESYS MCP Server Contributors:
#  one set_property is one transaction, so a page of 100 elements took minutes)
_types = {}


def _type(name):
    if name in _types:
        return _types[name]
    from System import AppDomain
    found = None
    for asm in AppDomain.CurrentDomain.GetAssemblies():
        try:
            found = asm.GetType(name)
        except Exception:
            found = None
        if found is not None:
            break
    _types[name] = found
    return found


def _static(type_name, prop):
    from System.Reflection import BindingFlags
    t = _type(type_name)
    if t is None:
        return None
    p = t.GetProperty(prop, BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Static)
    return p.GetValue(None, None) if p is not None else None


def _pset(o, name, value):
    t = o.GetType()
    for it in [t] + list(t.GetInterfaces()):
        p = it.GetProperty(name)
        if p is not None and p.CanWrite:
            p.SetValue(o, value, None)
            return
    raise AttributeError(name)


def _enum(type_name, wanted):
    import System
    t = _type(type_name)
    if t is None:
        raise Exception('%s not found' % type_name)
    names = list(System.Enum.GetNames(t))
    for n in names:
        if n.lower() == wanted.lower():
            return System.Enum.Parse(t, n)
    for n in names:
        if wanted.lower() in n.lower():
            return System.Enum.Parse(t, n)
    raise Exception('%s has no %s (has %s)' % (type_name, wanted, ', '.join(names)))


def _creator(kind):
    from System.Reflection import BindingFlags
    t = _type('_3S.CoDeSys.ScriptDriverVisualization.APEnvironment')
    f = t.GetMethod('CreateVisualElemCreatorFactory', BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Static).Invoke(None, None)
    return f.CreateInstance(kind)


def fast_elements(proj, visu, els):
    """Shapes and pictures in one transaction. Returns the indexes it made; the rest goes the slow way."""
    import System
    import clr
    clr.AddReference('System.Drawing')
    import System.Drawing as SD
    mgr = None
    for t in ('_3S.CoDeSys.VisualEditor.APEnvironment', '_3S.CoDeSys.SecurityManager.APEnvironment'):
        mgr = _static(t, 'ObjectMgr')
        if mgr is not None:
            break
    if mgr is None or _type('_3S.CoDeSys.ScriptDriverVisualization.APEnvironment') is None:
        raise Exception('element creators not reachable')
    done = []
    mo = mgr.GetObjectToModify(proj.handle, visu.guid)
    ok = False
    try:
        vo = mo.Object
        lst = vo.VisualElemList
        for k, el in enumerate(els):
            if el['kind'] == 'button':
                continue
            label = 'E%d' % k
            try:
                if el['kind'] == 'image':
                    cr = _creator('VisuFbElemImage')
                    _pset(cr, 'BitmapID', el['pool'] + '.' + el['image'])
                    _pset(cr, 'Position', SD.Rectangle(int(el['x']), int(el['y']), int(el['w']), int(el['h'])))
                else:
                    cr = _creator('VisuFbElemSimple')
                    _pset(cr, 'Type', _enum('_3S.CoDeSys.VisualElem.VisuEnumSimpleType', 'CIRCLE' if el['kind'] == 'circle' else 'RECTANGLE'))
                    _pset(cr, 'Position', SD.Rectangle(int(el['x']), int(el['y']), int(el['w']), int(el['h'])))
                    if el.get('text'):
                        _pset(cr, 'Text', el['text'])
                        _pset(cr, 'HorizontalAlignment', _enum('_3S.CoDeSys.VisualElem.VisuEnumHorizontalAlignment', el.get('align') or 'HCENTER'))
                        try:
                            m = cr.GetType().GetInterface('ITextElementCreator').GetMethod('SetFont')
                            m.Invoke(cr, System.Array[object]([SD.Font('Arial', float(el.get('size') or 11)), color(el.get('color') or '#37474f')]))
                        except Exception:
                            pass
                    if el.get('transparent'):
                        try:
                            _pset(cr, 'FillAttributes', _enum('_3S.CoDeSys.VisualElem.VisuEnumBrushStyle', 'NULL'))
                        except Exception:
                            _pset(cr, 'FillAttributes', _enum('_3S.CoDeSys.VisualElem.VisuEnumBrushStyle', 'HOLLOW'))
                        _pset(cr, 'FrameAttributes', _enum('_3S.CoDeSys.VisualElem.VisuEnumPenStyle', 'HOLLOW'))
                    else:
                        _pset(cr, 'Color', color(el.get('fill') or '#ffffff'))
                        _pset(cr, 'FrameColor', color(el.get('frame') or el.get('fill') or '#000000'))
                    if el.get('toggle'):
                        _pset(cr, 'ToggleColorExpression', el['toggle'])
                        _pset(cr, 'ColorAlarm', color(el['onFill']))
                        _pset(cr, 'FrameColorAlarm', color(el.get('onFrame') or el.get('frame') or el['onFill']))
                    if el.get('textVar'):
                        _pset(cr, 'TextVariableExpression', el['textVar'])
                elem = cr.CreateVisualElement(label)
                elem.Id = vo.UniqueId
                elem.OwningObjectGuid = vo.MetaObject.ObjectGuid
                lst.Add(elem)
                done.append(k)
            except Exception as ex:
                # all or nothing: the drawing order must stay (the background first, the pictures over it)
                raise Exception('%s (%s): %s' % (label, el['kind'], text(ex)[:200]))
        ok = True
    finally:
        mgr.SetObject(mo, ok, None)
    return done


def setp(e, label, paths, value):
    """set_property with the first path that works (the property view's labels)."""
    last = None
    for p in paths:
        try:
            e.set_property(p, value)
            return True
        except Exception as ex:
            last = ex
    problem('%s: %s = %s (%s)' % (label, paths[0], text(value)[:40], text(last)[:120]))
    return False


def find(parent, name):
    for ch in parent.get_children(False):
        try:
            if ch.get_name(False).lower() == name.lower():
                return ch
        except Exception:
            pass
    return None


def element_type(names):
    T = se.VisualElementType
    for n in names:
        if hasattr(T, n):
            return getattr(T, n)
    raise Exception('no element type ' + '/'.join(names) + ' (has: ' + ', '.join([x for x in dir(T) if not x.startswith('_')]) + ')')


def main():
    with io.open(JOB, 'r', encoding='utf-8-sig') as f:
        job = json.load(f)
    proj = projects.primary
    if proj is None and job.get('project'):
        log('Opening ' + job['project'])
        proj = projects.open(job['project'])
    if proj is None:
        log('No project is open in CODESYS. Open your project, then run this script again.')
        return False
    app = proj.active_application
    if app is None:
        log('The project has no active application.')
        return False
    log('Project: %s, application: %s' % (proj.path, app.get_name(False)))
    if not hasattr(app, 'create_visualobject'):
        log('This CODESYS has no visualization scripting (CODESYS Visualization 4.x is needed).')
        return False

    # HMI buttons: GVL PlantHMI (TRUE while a button is pressed)
    if job.get('gvlName'):
        g = find(app, job['gvlName'])
        try:
            if g is None:
                g = app.create_gvl(job['gvlName'])
                log('GVL %s added' % job['gvlName'])
            g.textual_declaration.replace(job['gvlDecl'])
        except Exception as ex:
            problem('GVL %s: %s' % (job['gvlName'], text(ex)))
    gvl_io = find(app, job.get('io', 'PlantIO'))
    if gvl_io is None:
        log('Note: no GVL %s in the application (Plant Builder: I/O tab > CODESYS GVL adds it).' % job.get('io', 'PlantIO'))
    else:
        try:
            import re
            decl = gvl_io.textual_declaration.text
            have = set(re.findall(r'^\s*(\w+)\s*:', decl, re.M))
            need = []
            for el in job['elements']:
                for k in ('toggle', 'textVar', 'tap'):
                    v = el.get(k) or ''
                    if v.startswith(job.get('io', 'PlantIO') + '.'):
                        n = re.match(r'\w*', v.split('.', 1)[1]).group(0)
                        if n not in have and n not in need:
                            need.append(n)
            if need:
                problem('%d signals of the screen are not in %s: %s. Plant Builder: I/O tab > CODESYS GVL has them all.' % (len(need), job.get('io', 'PlantIO'), ', '.join(need[:12]) + (' ...' if len(need) > 12 else '')))
        except Exception as ex:
            log('PlantIO check skipped: ' + text(ex))

    # pictures: an image pool with the PNG files embedded
    pool_name = job['pool']
    old = find(app, pool_name)
    if old is not None:
        old.remove()
    if job.get('images'):
        pool = app.create_imagepool(pool_name)
        n = 0
        for im in job['images']:
            try:
                pool.images.add(im['name'], os.path.join(HERE, 'images', im['name'] + '.png'), se.ImageLinkType.Embedded, se.AutoUpdateMode.Never)
                n += 1
            except Exception as ex:
                problem('picture %s: %s' % (im['name'], text(ex)))
        log('Pictures: %d of %d in image pool %s' % (n, len(job['images']), pool_name))

    # the screen
    name = job['name']
    old = find(app, name)
    if old is not None:
        old.remove()
    # an open editor of the old screen can keep its id alive for a moment: try again, as a second run does
    visu = None
    for attempt in range(4):
        try:
            visu = app.create_visualobject(name)
            break
        except Exception as ex:
            if attempt == 3:
                raise
            log('Screen %s: CODESYS was not ready (%s), trying again' % (name, text(ex)[:80]))
            try:
                system.process_events()
            except Exception:
                pass
            import time
            time.sleep(1.0)
            old = find(app, name)
            if old is not None:
                try:
                    old.remove()
                except Exception:
                    pass
    els = job['elements']
    for el in els:
        el['pool'] = pool_name
    fast = []
    try:
        fast = fast_elements(proj, visu, els)
        log('Fast: %d of %d elements in one step' % (len(fast), len(els)))
    except Exception as ex:
        log('Fast way not available (%s): element by element' % text(ex)[:150])
    made = len(fast)
    for k, el in enumerate(els):
        if k in fast:
            continue
        label = '%s#%d' % (el['kind'], k)
        try:
            if el['kind'] == 'image':
                e = visu.visual_element_list.add_element(element_type(['Image', 'Bitmap']))
            elif el['kind'] == 'button':
                e = visu.visual_element_list.add_element(element_type(['Button']))
            elif el['kind'] == 'circle':
                e = visu.visual_element_list.add_element(element_type(['Ellipse', 'Circle']))
            else:
                e = visu.visual_element_list.add_element(element_type(['Rectangle']))
        except Exception as ex:
            problem('%s: not added: %s' % (label, text(ex)))
            continue
        made += 1
        if el['kind'] == 'image':
            # the picture first: setting it gives the element the picture's own size
            setp(e, label, ['Static ID', 'Image ID'], pool_name + '.' + el['image'])
        for p, v in (('Position.X', el['x']), ('Position.Y', el['y']), ('Position.Width', el['w']), ('Position.Height', el['h'])):
            setp(e, label, [p], int(v))
        if el['kind'] == 'image':
            continue
        if el.get('text'):
            setp(e, label, ['Texts.Text'], el['text'])
        if el.get('textVar'):
            setp(e, label, ['Text variables.Text variable'], el['textVar'])
        if el.get('size') or el.get('color') or el.get('align'):
            if el.get('align'):
                setp(e, label, ['Text properties.Horizontal alignment'], el['align'])
        if el['kind'] == 'button':
            setp(e, label, ['Input configuration.Tap.Variable'], el['tap'])
            continue
        if el.get('transparent'):
            setp(e, label, ['Colors.Normal state.Fill color'], color('#ffffff', 0))
            setp(e, label, ['Colors.Normal state.Frame color'], color('#ffffff', 0))
        elif el.get('fill'):
            setp(e, label, ['Colors.Normal state.Fill color'], color(el['fill']))
            setp(e, label, ['Colors.Normal state.Frame color'], color(el.get('frame') or el['fill']))
        if el.get('toggle'):
            setp(e, label, ['Color variables.Toggle color'], el['toggle'])
            setp(e, label, ['Colors.Alarm state.Fill color'], color(el['onFill']))
            setp(e, label, ['Colors.Alarm state.Frame color'], color(el.get('onFrame') or el.get('frame') or el['onFill']))
    log('Screen %s: %d of %d elements' % (name, made, len(els)))
    return True


try:
    import scriptengine as se
except Exception:
    se = None
ok = False
try:
    ok = main()
except Exception as ex:
    import traceback
    log('FAILED: ' + text(ex))
    log(traceback.format_exc())
log('DONE %s problems=%d' % (ok, len(problems)))
save_log()
try:
    msg = '\n'.join(lines[-12:])
    system.ui.info('Plant Builder: ' + ('screen built. Build the application (it checks the screen), then save the project.\n\n' if ok and not problems else 'see the details.\n\n') + msg)
except Exception:
    pass
