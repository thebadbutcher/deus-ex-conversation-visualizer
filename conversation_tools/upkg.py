"""Minimal Unreal Engine 1 package reader: name/import/export tables + tagged properties."""
import struct


class Pkg:
    def __init__(self, path):
        self.d = open(path, "rb").read()
        d = self.d
        tag, self.ver, lic, flags, nc, no, ec, eo, ic, io = struct.unpack_from("<IHHIIIIIII", d, 0)
        assert tag == 0x9E2A83C1, "not an Unreal package"
        self.p = no
        self.names = []
        for _ in range(nc):
            if self.ver >= 64:
                ln = self.ci()
                s = d[self.p:self.p + ln - 1].decode("latin-1")
                self.p += ln
            else:
                e = d.index(b"\0", self.p)
                s = d[self.p:e].decode("latin-1")
                self.p = e + 1
            self.p += 4
            self.names.append(s)
        self.p = io
        self.imports = []
        for _ in range(ic):
            cp = self.ci(); cn = self.ci(); pk = self.i32(); on = self.ci()
            self.imports.append({"class": self.names[cn], "name": self.names[on], "outer": pk})
        self.p = eo
        self.exports = []
        for _ in range(ec):
            cl = self.ci(); su = self.ci(); pk = self.i32(); on = self.ci(); fl = self.u32()
            sz = self.ci(); off = self.ci() if sz > 0 else 0
            self.exports.append({"class": cl, "name": self.names[on], "outer": pk, "flags": fl, "size": sz, "off": off})
        self.cache = {}

    # primitives
    def ci(self):
        d = self.d
        b = d[self.p]; self.p += 1
        neg = b & 0x80
        v = b & 0x3F
        if b & 0x40:
            sh = 6
            for _ in range(4):
                b = d[self.p]; self.p += 1
                v |= (b & 0x7F) << sh
                sh += 7
                if not b & 0x80:
                    break
        return -v if neg else v

    def i32(self):
        v = struct.unpack_from("<i", self.d, self.p)[0]; self.p += 4; return v

    def u32(self):
        v = struct.unpack_from("<I", self.d, self.p)[0]; self.p += 4; return v

    def class_name(self, ref):
        if ref == 0:
            return "Class"
        return self.imports[-ref - 1]["name"] if ref < 0 else self.exports[ref - 1]["name"]

    def ref_name(self, ref):
        if ref == 0:
            return None
        return self.imports[-ref - 1]["name"] if ref < 0 else self.exports[ref - 1]["name"]

    def props(self, idx):
        """Tagged properties of export idx (1-based). Object refs stay as ints."""
        if idx in self.cache:
            return self.cache[idx]
        e = self.exports[idx - 1]
        self.p = e["off"]
        end = e["off"] + e["size"]
        if e["flags"] & 0x02000000:  # RF_HasStack
            self.ci(); self.ci(); self.p += 8; self.ci()
        out = {}
        while self.p < end:
            name = self.names[self.ci()]
            if name == "None":
                break
            info = self.d[self.p]; self.p += 1
            typ = info & 0x0F
            sc = (info >> 4) & 7
            arr = info & 0x80
            if typ == 10:
                self.ci()  # struct name
            size = {0: 1, 1: 2, 2: 4, 3: 12, 4: 16}.get(sc)
            if size is None:
                if sc == 5:
                    size = self.d[self.p]; self.p += 1
                elif sc == 6:
                    size = struct.unpack_from("<H", self.d, self.p)[0]; self.p += 2
                else:
                    size = self.u32()
            index = 0
            if arr and typ != 3:
                b = self.d[self.p]; self.p += 1
                if b & 0x80 == 0:
                    index = b
                elif b & 0xC0 == 0x80:
                    index = ((b & 0x7F) << 8) | self.d[self.p]; self.p += 1
                else:
                    index = ((b & 0x3F) << 24) | int.from_bytes(self.d[self.p:self.p + 3], "big"); self.p += 3
            start = self.p
            if typ == 1:
                val = self.d[self.p]
            elif typ == 2:
                val = struct.unpack_from("<i", self.d, self.p)[0]
            elif typ == 3:
                val = bool(arr)
                size = 0
            elif typ == 4:
                val = struct.unpack_from("<f", self.d, self.p)[0]
            elif typ in (5, 8):
                val = ("ref", self.ci())
            elif typ == 6:
                val = self.names[self.ci()]
            elif typ == 13:
                ln = self.ci()
                val = self.d[self.p:self.p + ln - 1].decode("latin-1") if ln > 0 else ""
            else:
                val = self.d[start:start + size]
            self.p = start + size
            key = name if index == 0 else f"{name}[{index}]"
            out[key] = val
        if e["class"] and self.class_name(e["class"]) == "ConEventRandomLabel":
            labels = []
            for _ in range(self.ci()):
                ln = self.ci()
                labels.append(self.d[self.p:self.p + ln - 1].decode("latin-1")); self.p += ln
            out["labels"] = labels
        self.cache[idx] = out
        return out
