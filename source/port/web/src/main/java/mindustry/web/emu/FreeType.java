package mindustry.web.emu;

import arc.freetype.*;
import org.teavm.jso.*;

import arc.files.*;
import arc.graphics.*;
import arc.struct.*;
import arc.util.*;

import java.nio.*;

public class FreeType{
    @org.teavm.jso.JSBody(script = "var M = window.arcNatives; var e = M._jni_take_error(); return e ? M.UTF8ToString(e) : null;")
    static native String jni$error();

    // @off
	/*JNI
	#include <ft2build.h>
	#include FT_FREETYPE_H
	#include FT_STROKER_H
	
	static jint lastError = 0;	
	 */

    public static int FT_PIXEL_MODE_NONE = 0;
    public static int FT_PIXEL_MODE_MONO = 1;
    public static int FT_PIXEL_MODE_GRAY = 2;
    public static int FT_PIXEL_MODE_GRAY2 = 3;
    public static int FT_PIXEL_MODE_GRAY4 = 4;
    public static int FT_PIXEL_MODE_LCD = 5;
    public static int FT_PIXEL_MODE_LCD_V = 6;
    public static int FT_ENCODING_NONE = 0;
    public static int FT_ENCODING_MS_SYMBOL = encode('s', 'y', 'm', 'b');
    public static int FT_ENCODING_UNICODE = encode('u', 'n', 'i', 'c');
    public static int FT_ENCODING_SJIS = encode('s', 'j', 'i', 's');
    public static int FT_ENCODING_GB2312 = encode('g', 'b', ' ', ' ');
    public static int FT_ENCODING_BIG5 = encode('b', 'i', 'g', '5');
    public static int FT_ENCODING_WANSUNG = encode('w', 'a', 'n', 's');
    public static int FT_ENCODING_JOHAB = encode('j', 'o', 'h', 'a');
    public static int FT_ENCODING_ADOBE_STANDARD = encode('A', 'D', 'O', 'B');
    public static int FT_ENCODING_ADOBE_EXPERT = encode('A', 'D', 'B', 'E');
    public static int FT_ENCODING_ADOBE_CUSTOM = encode('A', 'D', 'B', 'C');
    public static int FT_ENCODING_ADOBE_LATIN_1 = encode('l', 'a', 't', '1');
    public static int FT_ENCODING_OLD_LATIN_2 = encode('l', 'a', 't', '2');
    public static int FT_ENCODING_APPLE_ROMAN = encode('a', 'r', 'm', 'n');
    public static int FT_FACE_FLAG_SCALABLE = (1);
    public static int FT_FACE_FLAG_FIXED_SIZES = (1 << 1);
    public static int FT_FACE_FLAG_FIXED_WIDTH = (1 << 2);
    public static int FT_FACE_FLAG_SFNT = (1 << 3);
    public static int FT_FACE_FLAG_HORIZONTAL = (1 << 4);
    public static int FT_FACE_FLAG_VERTICAL = (1 << 5);
    public static int FT_FACE_FLAG_KERNING = (1 << 6);
    public static int FT_FACE_FLAG_FAST_GLYPHS = (1 << 7);
    public static int FT_FACE_FLAG_MULTIPLE_MASTERS = (1 << 8);
    public static int FT_FACE_FLAG_GLYPH_NAMES = (1 << 9);
    public static int FT_FACE_FLAG_EXTERNAL_STREAM = (1 << 10);
    public static int FT_FACE_FLAG_HINTER = (1 << 11);
    public static int FT_FACE_FLAG_CID_KEYED = (1 << 12);
    public static int FT_FACE_FLAG_TRICKY = (1 << 13);
    public static int FT_STYLE_FLAG_ITALIC = (1);
    public static int FT_STYLE_FLAG_BOLD = (1 << 1);
    public static int FT_LOAD_DEFAULT = 0x0;
    public static int FT_LOAD_NO_SCALE = 0x1;
    public static int FT_LOAD_NO_HINTING = 0x2;
    public static int FT_LOAD_RENDER = 0x4;
    public static int FT_LOAD_NO_BITMAP = 0x8;
    public static int FT_LOAD_VERTICAL_LAYOUT = 0x10;
    public static int FT_LOAD_FORCE_AUTOHINT = 0x20;
    public static int FT_LOAD_CROP_BITMAP = 0x40;
    public static int FT_LOAD_PEDANTIC = 0x80;
    public static int FT_LOAD_IGNORE_GLOBAL_ADVANCE_WIDTH = 0x200;
    public static int FT_LOAD_NO_RECURSE = 0x400;
    public static int FT_LOAD_IGNORE_TRANSFORM = 0x800;
    public static int FT_LOAD_MONOCHROME = 0x1000;
    public static int FT_LOAD_LINEAR_DESIGN = 0x2000;
    public static int FT_LOAD_NO_AUTOHINT = 0x8000;
    public static int FT_LOAD_TARGET_NORMAL = 0x0;
    public static int FT_LOAD_TARGET_LIGHT = 0x10000;
    public static int FT_LOAD_TARGET_MONO = 0x20000;
    public static int FT_LOAD_TARGET_LCD = 0x30000;
    public static int FT_LOAD_TARGET_LCD_V = 0x40000;
    public static int FT_RENDER_MODE_NORMAL = 0;
    public static int FT_RENDER_MODE_LIGHT = 1;
    public static int FT_RENDER_MODE_MONO = 2;
    public static int FT_RENDER_MODE_LCD = 3;
    public static int FT_RENDER_MODE_LCD_V = 4;
    public static int FT_RENDER_MODE_MAX = 5;
    public static int FT_KERNING_DEFAULT = 0;
    public static int FT_KERNING_UNFITTED = 1;
    public static int FT_KERNING_UNSCALED = 2;
    public static int FT_STROKER_LINECAP_BUTT = 0;
    public static int FT_STROKER_LINECAP_ROUND = 1;
    public static int FT_STROKER_LINECAP_SQUARE = 2;
    public static int FT_STROKER_LINEJOIN_ROUND = 0;
    public static int FT_STROKER_LINEJOIN_BEVEL = 1;
    public static int FT_STROKER_LINEJOIN_MITER_VARIABLE = 2;
    public static int FT_STROKER_LINEJOIN_MITER = FT_STROKER_LINEJOIN_MITER_VARIABLE;
    public static int FT_STROKER_LINEJOIN_MITER_FIXED = 3;

    /**
     * @return returns the last error code FreeType reported
     */
    static int getLastErrorCode(){
        int result = getLastErrorCode$wasm();
        return result;
    }

    @org.teavm.jso.JSBody(params = {}, script = "var M = window.arcNatives;  var r = M._FreeType_getLastErrorCode();  return r;")
    private static native int getLastErrorCode$wasm();

    private static int encode(char a, char b, char c, char d){
        return (a << 24) | (b << 16) | (c << 8) | d;
    }

    public static Library initFreeType(){
        //natives come from arc-natives.wasm
        long address = initFreeTypeJni();
        if(address == 0) throw new ArcRuntimeException("Couldn't initialize FreeType library, FreeType error code: " + getLastErrorCode());
        else return new Library(address);
    }

    private static long initFreeTypeJni(){
        long result = initFreeTypeJni$wasm();
        return result;
    }

    @org.teavm.jso.JSBody(params = {}, script = "var M = window.arcNatives;  var r = M._FreeType_initFreeTypeJni();  return r;")
    private static native int initFreeTypeJni$wasm();

    public static int toInt(int value){
        return ((value + 63) & -64) >> 6;
    }

    private static class Pointer{
        long address;

        Pointer(long address){
            this.address = address;
        }
    }

    public static class Library extends Pointer implements Disposable{
        LongMap<ByteBuffer> fontData = new LongMap<>();

        Library(long address){
            super(address);
        }

        private static void doneFreeType(long library){
            doneFreeType$wasm((int)library);
        }

        @org.teavm.jso.JSBody(params = {"library"}, script = "var M = window.arcNatives;  var r = M._FreeType_Library_doneFreeType(library);  ")
        private static native void doneFreeType$wasm(int library);

        private static long newMemoryFace(long library, ByteBuffer data, int dataSize, int faceIndex){
            long result = newMemoryFace$wasm((int)library, data, dataSize, faceIndex);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"library", "data", "dataSize", "faceIndex"}, script = "var M = window.arcNatives; var p_data = M._malloc(data.length || 1); M.HEAPU8.set(data, p_data); var r = M._FreeType_Library_newMemoryFace(library, p_data, dataSize, faceIndex);  return r;")
        private static native int newMemoryFace$wasm(int library, @JSBuffer(JSBufferType.UINT8) java.nio.Buffer data, int dataSize, int faceIndex);

        private static long strokerNew(long library){
            long result = strokerNew$wasm((int)library);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"library"}, script = "var M = window.arcNatives;  var r = M._FreeType_Library_strokerNew(library);  return r;")
        private static native int strokerNew$wasm(int library);

        @Override
        public void dispose(){
            doneFreeType(address);
            for(ByteBuffer buffer : fontData.values()){
                if(Buffers.isUnsafeByteBuffer(buffer))
                    Buffers.disposeUnsafeByteBuffer(buffer);
            }
        }

        public Face newFace(Fi font, int faceIndex){
            byte[] data = font.readBytes();
            return newMemoryFace(data, data.length, faceIndex);
        }

        public Face newMemoryFace(byte[] data, int dataSize, int faceIndex){
            ByteBuffer buffer = Buffers.newUnsafeByteBuffer(data.length);
            Buffers.copy(data, 0, buffer, data.length);
            return newMemoryFace(buffer, faceIndex);
        }

        public Face newMemoryFace(ByteBuffer buffer, int faceIndex){
            long face = newMemoryFace(address, buffer, buffer.remaining(), faceIndex);
            if(face == 0){
                if(Buffers.isUnsafeByteBuffer(buffer))
                    Buffers.disposeUnsafeByteBuffer(buffer);
                throw new ArcRuntimeException("Couldn't load font, FreeType error code: " + getLastErrorCode());
            }else{
                fontData.put(face, buffer);
                return new Face(face, this);
            }
        }

        public Stroker createStroker(){
            long stroker = strokerNew(address);
            if(stroker == 0) throw new ArcRuntimeException("Couldn't create FreeType stroker, FreeType error code: " + getLastErrorCode());
            return new Stroker(stroker);
        }
    }

    public static class Face extends Pointer implements Disposable{
        Library library;

        public Face(long address, Library library){
            super(address);
            this.library = library;
        }

        private static void doneFace(long face){
            doneFace$wasm((int)face);
        }

        @org.teavm.jso.JSBody(params = {"face"}, script = "var M = window.arcNatives;  var r = M._FreeType_Face_doneFace(face);  ")
        private static native void doneFace$wasm(int face);

        private static int getFaceFlags(long face){
            int result = getFaceFlags$wasm((int)face);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"face"}, script = "var M = window.arcNatives;  var r = M._FreeType_Face_getFaceFlags(face);  return r;")
        private static native int getFaceFlags$wasm(int face);

        private static int getStyleFlags(long face){
            int result = getStyleFlags$wasm((int)face);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"face"}, script = "var M = window.arcNatives;  var r = M._FreeType_Face_getStyleFlags(face);  return r;")
        private static native int getStyleFlags$wasm(int face);

        private static int getNumGlyphs(long face){
            int result = getNumGlyphs$wasm((int)face);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"face"}, script = "var M = window.arcNatives;  var r = M._FreeType_Face_getNumGlyphs(face);  return r;")
        private static native int getNumGlyphs$wasm(int face);

        private static int getAscender(long face){
            int result = getAscender$wasm((int)face);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"face"}, script = "var M = window.arcNatives;  var r = M._FreeType_Face_getAscender(face);  return r;")
        private static native int getAscender$wasm(int face);

        private static int getDescender(long face){
            int result = getDescender$wasm((int)face);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"face"}, script = "var M = window.arcNatives;  var r = M._FreeType_Face_getDescender(face);  return r;")
        private static native int getDescender$wasm(int face);

        private static int getHeight(long face){
            int result = getHeight$wasm((int)face);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"face"}, script = "var M = window.arcNatives;  var r = M._FreeType_Face_getHeight(face);  return r;")
        private static native int getHeight$wasm(int face);

        private static int getMaxAdvanceWidth(long face){
            int result = getMaxAdvanceWidth$wasm((int)face);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"face"}, script = "var M = window.arcNatives;  var r = M._FreeType_Face_getMaxAdvanceWidth(face);  return r;")
        private static native int getMaxAdvanceWidth$wasm(int face);

        private static int getMaxAdvanceHeight(long face){
            int result = getMaxAdvanceHeight$wasm((int)face);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"face"}, script = "var M = window.arcNatives;  var r = M._FreeType_Face_getMaxAdvanceHeight(face);  return r;")
        private static native int getMaxAdvanceHeight$wasm(int face);

        private static int getUnderlinePosition(long face){
            int result = getUnderlinePosition$wasm((int)face);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"face"}, script = "var M = window.arcNatives;  var r = M._FreeType_Face_getUnderlinePosition(face);  return r;")
        private static native int getUnderlinePosition$wasm(int face);

        private static int getUnderlineThickness(long face){
            int result = getUnderlineThickness$wasm((int)face);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"face"}, script = "var M = window.arcNatives;  var r = M._FreeType_Face_getUnderlineThickness(face);  return r;")
        private static native int getUnderlineThickness$wasm(int face);

        private static boolean selectSize(long face, int strike_index){
            boolean result = selectSize$wasm((int)face, strike_index);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"face", "strike_index"}, script = "var M = window.arcNatives;  var r = M._FreeType_Face_selectSize(face, strike_index);  return !!r;")
        private static native boolean selectSize$wasm(int face, int strike_index);

        private static boolean setCharSize(long face, int charWidth, int charHeight, int horzResolution, int vertResolution){
            boolean result = setCharSize$wasm((int)face, charWidth, charHeight, horzResolution, vertResolution);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"face", "charWidth", "charHeight", "horzResolution", "vertResolution"}, script = "var M = window.arcNatives;  var r = M._FreeType_Face_setCharSize(face, charWidth, charHeight, horzResolution, vertResolution);  return !!r;")
        private static native boolean setCharSize$wasm(int face, int charWidth, int charHeight, int horzResolution, int vertResolution);

        private static boolean setPixelSizes(long face, int pixelWidth, int pixelHeight){
            boolean result = setPixelSizes$wasm((int)face, pixelWidth, pixelHeight);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"face", "pixelWidth", "pixelHeight"}, script = "var M = window.arcNatives;  var r = M._FreeType_Face_setPixelSizes(face, pixelWidth, pixelHeight);  return !!r;")
        private static native boolean setPixelSizes$wasm(int face, int pixelWidth, int pixelHeight);

        private static boolean loadGlyph(long face, int glyphIndex, int loadFlags){
            boolean result = loadGlyph$wasm((int)face, glyphIndex, loadFlags);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"face", "glyphIndex", "loadFlags"}, script = "var M = window.arcNatives;  var r = M._FreeType_Face_loadGlyph(face, glyphIndex, loadFlags);  return !!r;")
        private static native boolean loadGlyph$wasm(int face, int glyphIndex, int loadFlags);

        private static boolean loadChar(long face, int charCode, int loadFlags){
            boolean result = loadChar$wasm((int)face, charCode, loadFlags);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"face", "charCode", "loadFlags"}, script = "var M = window.arcNatives;  var r = M._FreeType_Face_loadChar(face, charCode, loadFlags);  return !!r;")
        private static native boolean loadChar$wasm(int face, int charCode, int loadFlags);

        private static long getGlyph(long face){
            long result = getGlyph$wasm((int)face);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"face"}, script = "var M = window.arcNatives;  var r = M._FreeType_Face_getGlyph(face);  return r;")
        private static native int getGlyph$wasm(int face);

        private static long getSize(long face){
            long result = getSize$wasm((int)face);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"face"}, script = "var M = window.arcNatives;  var r = M._FreeType_Face_getSize(face);  return r;")
        private static native int getSize$wasm(int face);

        private static boolean hasKerning(long face){
            boolean result = hasKerning$wasm((int)face);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"face"}, script = "var M = window.arcNatives;  var r = M._FreeType_Face_hasKerning(face);  return !!r;")
        private static native boolean hasKerning$wasm(int face);

        private static int getKerning(long face, int leftGlyph, int rightGlyph, int kernMode){
            int result = getKerning$wasm((int)face, leftGlyph, rightGlyph, kernMode);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"face", "leftGlyph", "rightGlyph", "kernMode"}, script = "var M = window.arcNatives;  var r = M._FreeType_Face_getKerning(face, leftGlyph, rightGlyph, kernMode);  return r;")
        private static native int getKerning$wasm(int face, int leftGlyph, int rightGlyph, int kernMode);

        private static int getCharIndex(long face, int charCode){
            int result = getCharIndex$wasm((int)face, charCode);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"face", "charCode"}, script = "var M = window.arcNatives;  var r = M._FreeType_Face_getCharIndex(face, charCode);  return r;")
        private static native int getCharIndex$wasm(int face, int charCode);

        @Override
        public void dispose(){
            doneFace(address);
            ByteBuffer buffer = library.fontData.get(address);
            if(buffer != null){
                library.fontData.remove(address);
                if(Buffers.isUnsafeByteBuffer(buffer))
                    Buffers.disposeUnsafeByteBuffer(buffer);
            }
        }

        public int getFaceFlags(){
            return getFaceFlags(address);
        }

        public int getStyleFlags(){
            return getStyleFlags(address);
        }

        public int getNumGlyphs(){
            return getNumGlyphs(address);
        }

        public int getAscender(){
            return getAscender(address);
        }

        public int getDescender(){
            return getDescender(address);
        }

        public int getHeight(){
            return getHeight(address);
        }

        public int getMaxAdvanceWidth(){
            return getMaxAdvanceWidth(address);
        }

        public int getMaxAdvanceHeight(){
            return getMaxAdvanceHeight(address);
        }

        public int getUnderlinePosition(){
            return getUnderlinePosition(address);
        }

        public int getUnderlineThickness(){
            return getUnderlineThickness(address);
        }

        public boolean selectSize(int strikeIndex){
            return selectSize(address, strikeIndex);
        }

        public boolean setCharSize(int charWidth, int charHeight, int horzResolution, int vertResolution){
            return setCharSize(address, charWidth, charHeight, horzResolution, vertResolution);
        }

        public boolean setPixelSizes(int pixelWidth, int pixelHeight){
            return setPixelSizes(address, pixelWidth, pixelHeight);
        }

        public boolean loadGlyph(int glyphIndex, int loadFlags){
            return loadGlyph(address, glyphIndex, loadFlags);
        }

        public boolean loadChar(int charCode, int loadFlags){
            return loadChar(address, charCode, loadFlags);
        }

        public GlyphSlot getGlyph(){
            return new GlyphSlot(getGlyph(address));
        }

        public Size getSize(){
            return new Size(getSize(address));
        }

        public boolean hasKerning(){
            return hasKerning(address);
        }

        public int getKerning(int leftGlyph, int rightGlyph, int kernMode){
            return getKerning(address, leftGlyph, rightGlyph, kernMode);
        }

        public int getCharIndex(int charCode){
            return getCharIndex(address, charCode);
        }

    }

    public static class Size extends Pointer{
        Size(long address){
            super(address);
        }

        private static long getMetrics(long address){
            long result = getMetrics$wasm((int)address);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"address"}, script = "var M = window.arcNatives;  var r = M._FreeType_Size_getMetrics(address);  return r;")
        private static native int getMetrics$wasm(int address);

        public SizeMetrics getMetrics(){
            return new SizeMetrics(getMetrics(address));
        }
    }

    public static class SizeMetrics extends Pointer{
        SizeMetrics(long address){
            super(address);
        }

        private static int getXppem(long metrics){
            int result = getXppem$wasm((int)metrics);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"metrics"}, script = "var M = window.arcNatives;  var r = M._FreeType_SizeMetrics_getXppem(metrics);  return r;")
        private static native int getXppem$wasm(int metrics);

        private static int getYppem(long metrics){
            int result = getYppem$wasm((int)metrics);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"metrics"}, script = "var M = window.arcNatives;  var r = M._FreeType_SizeMetrics_getYppem(metrics);  return r;")
        private static native int getYppem$wasm(int metrics);

        private static int getXscale(long metrics){
            int result = getXscale$wasm((int)metrics);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"metrics"}, script = "var M = window.arcNatives;  var r = M._FreeType_SizeMetrics_getXscale(metrics);  return r;")
        private static native int getXscale$wasm(int metrics);

        private static int getYscale(long metrics){
            int result = getYscale$wasm((int)metrics);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"metrics"}, script = "var M = window.arcNatives;  var r = M._FreeType_SizeMetrics_getYscale(metrics);  return r;")
        private static native int getYscale$wasm(int metrics);

        private static int getAscender(long metrics){
            int result = getAscender$wasm((int)metrics);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"metrics"}, script = "var M = window.arcNatives;  var r = M._FreeType_SizeMetrics_getAscender(metrics);  return r;")
        private static native int getAscender$wasm(int metrics);

        private static int getDescender(long metrics){
            int result = getDescender$wasm((int)metrics);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"metrics"}, script = "var M = window.arcNatives;  var r = M._FreeType_SizeMetrics_getDescender(metrics);  return r;")
        private static native int getDescender$wasm(int metrics);

        private static int getHeight(long metrics){
            int result = getHeight$wasm((int)metrics);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"metrics"}, script = "var M = window.arcNatives;  var r = M._FreeType_SizeMetrics_getHeight(metrics);  return r;")
        private static native int getHeight$wasm(int metrics);

        private static int getMaxAdvance(long metrics){
            int result = getMaxAdvance$wasm((int)metrics);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"metrics"}, script = "var M = window.arcNatives;  var r = M._FreeType_SizeMetrics_getMaxAdvance(metrics);  return r;")
        private static native int getMaxAdvance$wasm(int metrics);

        public int getXppem(){
            return getXppem(address);
        }

        public int getYppem(){
            return getYppem(address);
        }

        public int getXScale(){
            return getXscale(address);
        }

        public int getYscale(){
            return getYscale(address);
        }

        public int getAscender(){
            return getAscender(address);
        }

        public int getDescender(){
            return getDescender(address);
        }

        public int getHeight(){
            return getHeight(address);
        }

        public int getMaxAdvance(){
            return getMaxAdvance(address);
        }
    }

    public static class GlyphSlot extends Pointer{
        GlyphSlot(long address){
            super(address);
        }

        private static long getMetrics(long slot){
            long result = getMetrics$wasm((int)slot);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"slot"}, script = "var M = window.arcNatives;  var r = M._FreeType_GlyphSlot_getMetrics(slot);  return r;")
        private static native int getMetrics$wasm(int slot);

        private static int getLinearHoriAdvance(long slot){
            int result = getLinearHoriAdvance$wasm((int)slot);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"slot"}, script = "var M = window.arcNatives;  var r = M._FreeType_GlyphSlot_getLinearHoriAdvance(slot);  return r;")
        private static native int getLinearHoriAdvance$wasm(int slot);

        private static int getLinearVertAdvance(long slot){
            int result = getLinearVertAdvance$wasm((int)slot);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"slot"}, script = "var M = window.arcNatives;  var r = M._FreeType_GlyphSlot_getLinearVertAdvance(slot);  return r;")
        private static native int getLinearVertAdvance$wasm(int slot);

        private static int getAdvanceX(long slot){
            int result = getAdvanceX$wasm((int)slot);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"slot"}, script = "var M = window.arcNatives;  var r = M._FreeType_GlyphSlot_getAdvanceX(slot);  return r;")
        private static native int getAdvanceX$wasm(int slot);

        private static int getAdvanceY(long slot){
            int result = getAdvanceY$wasm((int)slot);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"slot"}, script = "var M = window.arcNatives;  var r = M._FreeType_GlyphSlot_getAdvanceY(slot);  return r;")
        private static native int getAdvanceY$wasm(int slot);

        private static int getFormat(long slot){
            int result = getFormat$wasm((int)slot);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"slot"}, script = "var M = window.arcNatives;  var r = M._FreeType_GlyphSlot_getFormat(slot);  return r;")
        private static native int getFormat$wasm(int slot);

        private static long getBitmap(long slot){
            long result = getBitmap$wasm((int)slot);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"slot"}, script = "var M = window.arcNatives;  var r = M._FreeType_GlyphSlot_getBitmap(slot);  return r;")
        private static native int getBitmap$wasm(int slot);

        private static int getBitmapLeft(long slot){
            int result = getBitmapLeft$wasm((int)slot);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"slot"}, script = "var M = window.arcNatives;  var r = M._FreeType_GlyphSlot_getBitmapLeft(slot);  return r;")
        private static native int getBitmapLeft$wasm(int slot);

        private static int getBitmapTop(long slot){
            int result = getBitmapTop$wasm((int)slot);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"slot"}, script = "var M = window.arcNatives;  var r = M._FreeType_GlyphSlot_getBitmapTop(slot);  return r;")
        private static native int getBitmapTop$wasm(int slot);

        private static boolean renderGlyph(long slot, int renderMode){
            boolean result = renderGlyph$wasm((int)slot, renderMode);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"slot", "renderMode"}, script = "var M = window.arcNatives;  var r = M._FreeType_GlyphSlot_renderGlyph(slot, renderMode);  return !!r;")
        private static native boolean renderGlyph$wasm(int slot, int renderMode);

        private static long getGlyph(long glyphSlot){
            long result = getGlyph$wasm((int)glyphSlot);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"glyphSlot"}, script = "var M = window.arcNatives;  var r = M._FreeType_GlyphSlot_getGlyph(glyphSlot);  return r;")
        private static native int getGlyph$wasm(int glyphSlot);

        public GlyphMetrics getMetrics(){
            return new GlyphMetrics(getMetrics(address));
        }

        public int getLinearHoriAdvance(){
            return getLinearHoriAdvance(address);
        }

        public int getLinearVertAdvance(){
            return getLinearVertAdvance(address);
        }

        public int getAdvanceX(){
            return getAdvanceX(address);
        }

        public int getAdvanceY(){
            return getAdvanceY(address);
        }

        public int getFormat(){
            return getFormat(address);
        }

        public Bitmap getBitmap(){
            return new Bitmap(getBitmap(address));
        }

        public int getBitmapLeft(){
            return getBitmapLeft(address);
        }

        public int getBitmapTop(){
            return getBitmapTop(address);
        }

        public boolean renderGlyph(int renderMode){
            return renderGlyph(address, renderMode);
        }

        public Glyph getGlyph(){
            long glyph = getGlyph(address);
            if(glyph == 0) throw new ArcRuntimeException("Couldn't get glyph, FreeType error code: " + getLastErrorCode());
            return new Glyph(glyph);
        }
    }

    public static class Glyph extends Pointer implements Disposable{
        private boolean rendered;

        Glyph(long address){
            super(address);
        }

        private static void done(long glyph){
            done$wasm((int)glyph);
        }

        @org.teavm.jso.JSBody(params = {"glyph"}, script = "var M = window.arcNatives;  var r = M._FreeType_Glyph_done(glyph);  ")
        private static native void done$wasm(int glyph);

        private static long strokeBorder(long glyph, long stroker, boolean inside){
            long result = strokeBorder$wasm((int)glyph, (int)stroker, inside);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"glyph", "stroker", "inside"}, script = "var M = window.arcNatives;  var r = M._FreeType_Glyph_strokeBorder(glyph, stroker, inside);  return r;")
        private static native int strokeBorder$wasm(int glyph, int stroker, boolean inside);

        private static long toBitmap(long glyph, int renderMode){
            long result = toBitmap$wasm((int)glyph, renderMode);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"glyph", "renderMode"}, script = "var M = window.arcNatives;  var r = M._FreeType_Glyph_toBitmap(glyph, renderMode);  return r;")
        private static native int toBitmap$wasm(int glyph, int renderMode);

        private static long getBitmap(long glyph){
            long result = getBitmap$wasm((int)glyph);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"glyph"}, script = "var M = window.arcNatives;  var r = M._FreeType_Glyph_getBitmap(glyph);  return r;")
        private static native int getBitmap$wasm(int glyph);

        private static int getLeft(long glyph){
            int result = getLeft$wasm((int)glyph);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"glyph"}, script = "var M = window.arcNatives;  var r = M._FreeType_Glyph_getLeft(glyph);  return r;")
        private static native int getLeft$wasm(int glyph);

        private static int getTop(long glyph){
            int result = getTop$wasm((int)glyph);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"glyph"}, script = "var M = window.arcNatives;  var r = M._FreeType_Glyph_getTop(glyph);  return r;")
        private static native int getTop$wasm(int glyph);

        @Override
        public void dispose(){
            done(address);
        }

        public void strokeBorder(Stroker stroker, boolean inside){
            address = strokeBorder(address, stroker.address, inside);
        }

        public void toBitmap(int renderMode){
            long bitmap = toBitmap(address, renderMode);
            if(bitmap == 0) throw new ArcRuntimeException("Couldn't render glyph, FreeType error code: " + getLastErrorCode());
            address = bitmap;
            rendered = true;
        }

        public Bitmap getBitmap(){
            if(!rendered){
                throw new ArcRuntimeException("Glyph is not yet rendered");
            }
            return new Bitmap(getBitmap(address));
        }

        public int getLeft(){
            if(!rendered){
                throw new ArcRuntimeException("Glyph is not yet rendered");
            }
            return getLeft(address);
        }

        public int getTop(){
            if(!rendered){
                throw new ArcRuntimeException("Glyph is not yet rendered");
            }
            return getTop(address);
        }

    }

    public static class Bitmap extends Pointer{
        Bitmap(long address){
            super(address);
        }

        private static int getRows(long bitmap){
            int result = getRows$wasm((int)bitmap);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"bitmap"}, script = "var M = window.arcNatives;  var r = M._FreeType_Bitmap_getRows(bitmap);  return r;")
        private static native int getRows$wasm(int bitmap);

        private static int getWidth(long bitmap){
            int result = getWidth$wasm((int)bitmap);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"bitmap"}, script = "var M = window.arcNatives;  var r = M._FreeType_Bitmap_getWidth(bitmap);  return r;")
        private static native int getWidth$wasm(int bitmap);

        private static int getPitch(long bitmap){
            int result = getPitch$wasm((int)bitmap);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"bitmap"}, script = "var M = window.arcNatives;  var r = M._FreeType_Bitmap_getPitch(bitmap);  return r;")
        private static native int getPitch$wasm(int bitmap);

        private static ByteBuffer getBuffer(long bitmap){
            org.teavm.jso.typedarrays.Int8Array data = getBuffer$wasm((int)bitmap);
            java.nio.ByteBuffer result = data == null ? null : java.nio.ByteBuffer.wrap(data.toJavaArray()).order(java.nio.ByteOrder.nativeOrder());
            return result;
        }

        @org.teavm.jso.JSBody(params = {"bitmap"}, script = "var M = window.arcNatives;  var r = M._FreeType_Bitmap_getBuffer(bitmap);  return r ? M.HEAP8.slice(r, r + M._jni_buffer_size()) : null;")
        private static native org.teavm.jso.typedarrays.Int8Array getBuffer$wasm(int bitmap);

        private static int getNumGray(long bitmap){
            int result = getNumGray$wasm((int)bitmap);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"bitmap"}, script = "var M = window.arcNatives;  var r = M._FreeType_Bitmap_getNumGray(bitmap);  return r;")
        private static native int getNumGray$wasm(int bitmap);

        private static int getPixelMode(long bitmap){
            int result = getPixelMode$wasm((int)bitmap);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"bitmap"}, script = "var M = window.arcNatives;  var r = M._FreeType_Bitmap_getPixelMode(bitmap);  return r;")
        private static native int getPixelMode$wasm(int bitmap);

        public int getRows(){
            return getRows(address);
        }

        public int getWidth(){
            return getWidth(address);
        }

        public int getPitch(){
            return getPitch(address);
        }
        // @off

        public ByteBuffer getBuffer(){
            if(getRows() == 0)
                // Issue #768 - CheckJNI frowns upon env->NewDirectByteBuffer with NULL buffer or capacity 0
                //                  "JNI WARNING: invalid values for address (0x0) or capacity (0)"
                //              FreeType sets FT_Bitmap::buffer to NULL when the bitmap is empty (e.g. for ' ')
                //              JNICheck is on by default on emulators and might have a point anyway...
                //              So let's avoid this and just return a dummy non-null non-zero buffer
                return Buffers.newByteBuffer(1);
            return getBuffer(address);
        }

        // @on
        public Pixmap getPixmap(Color color, float gamma){
            int width = getWidth(), rows = getRows();
            ByteBuffer src = getBuffer();
            Pixmap pixmap;
            int pixelMode = getPixelMode();
            int rowBytes = Math.abs(getPitch()); // We currently ignore negative pitch.

            pixmap = new Pixmap(width, rows);
            int rgba = color.rgba8888();
            byte[] srcRow = new byte[rowBytes];
            int[] dstRow = new int[width];
            IntBuffer dst = pixmap.pixels.asIntBuffer();
            if(pixelMode == FT_PIXEL_MODE_MONO){
                // Use the specified color for each set bit.
                for(int y = 0; y < rows; y++){
                    src.get(srcRow);
                    for(int i = 0, x = 0; x < width; i++, x += 8){
                        byte b = srcRow[i];
                        for(int ii = 0, n = Math.min(8, width - x); ii < n; ii++){
                            if((b & (1 << (7 - ii))) != 0)
                                dstRow[x + ii] = rgba;
                            else
                                dstRow[x + ii] = 0;
                        }
                    }
                    dst.put(dstRow);
                }
            }else{
                // Use the specified color for RGB, blend the FreeType bitmap with alpha.
                int rgb = rgba & 0xffffff00;
                int a = rgba & 0xff;
                for(int y = 0; y < rows; y++){
                    src.get(srcRow);
                    for(int x = 0; x < width; x++){
                        // Zero raised to any power is always zero.
                        // 255 (=one) raised to any power is always one.
                        // We only need Math.pow() when alpha is NOT zero and NOT one.
                        int alpha = srcRow[x] & 0xff;
                        if(alpha == 0)
                            dstRow[x] = rgb;
                        else if(alpha == 255)
                            dstRow[x] = rgb | a;
                        else
                            dstRow[x] = rgb | (int)(a * (float)Math.pow(alpha / 255f, gamma)); // Inverse gamma.
                    }
                    dst.put(dstRow);
                }
            }

            return pixmap;
        }

        public int getNumGray(){
            return getNumGray(address);
        }

        public int getPixelMode(){
            return getPixelMode(address);
        }
    }

    public static class GlyphMetrics extends Pointer{
        GlyphMetrics(long address){
            super(address);
        }

        private static int getWidth(long metrics){
            int result = getWidth$wasm((int)metrics);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"metrics"}, script = "var M = window.arcNatives;  var r = M._FreeType_GlyphMetrics_getWidth(metrics);  return r;")
        private static native int getWidth$wasm(int metrics);

        private static int getHeight(long metrics){
            int result = getHeight$wasm((int)metrics);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"metrics"}, script = "var M = window.arcNatives;  var r = M._FreeType_GlyphMetrics_getHeight(metrics);  return r;")
        private static native int getHeight$wasm(int metrics);

        private static int getHoriBearingX(long metrics){
            int result = getHoriBearingX$wasm((int)metrics);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"metrics"}, script = "var M = window.arcNatives;  var r = M._FreeType_GlyphMetrics_getHoriBearingX(metrics);  return r;")
        private static native int getHoriBearingX$wasm(int metrics);

        private static int getHoriBearingY(long metrics){
            int result = getHoriBearingY$wasm((int)metrics);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"metrics"}, script = "var M = window.arcNatives;  var r = M._FreeType_GlyphMetrics_getHoriBearingY(metrics);  return r;")
        private static native int getHoriBearingY$wasm(int metrics);

        private static int getHoriAdvance(long metrics){
            int result = getHoriAdvance$wasm((int)metrics);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"metrics"}, script = "var M = window.arcNatives;  var r = M._FreeType_GlyphMetrics_getHoriAdvance(metrics);  return r;")
        private static native int getHoriAdvance$wasm(int metrics);

        private static int getVertBearingX(long metrics){
            int result = getVertBearingX$wasm((int)metrics);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"metrics"}, script = "var M = window.arcNatives;  var r = M._FreeType_GlyphMetrics_getVertBearingX(metrics);  return r;")
        private static native int getVertBearingX$wasm(int metrics);

        private static int getVertBearingY(long metrics){
            int result = getVertBearingY$wasm((int)metrics);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"metrics"}, script = "var M = window.arcNatives;  var r = M._FreeType_GlyphMetrics_getVertBearingY(metrics);  return r;")
        private static native int getVertBearingY$wasm(int metrics);

        private static int getVertAdvance(long metrics){
            int result = getVertAdvance$wasm((int)metrics);
            return result;
        }

        @org.teavm.jso.JSBody(params = {"metrics"}, script = "var M = window.arcNatives;  var r = M._FreeType_GlyphMetrics_getVertAdvance(metrics);  return r;")
        private static native int getVertAdvance$wasm(int metrics);

        public int getWidth(){
            return getWidth(address);
        }

        public int getHeight(){
            return getHeight(address);
        }

        public int getHoriBearingX(){
            return getHoriBearingX(address);
        }

        public int getHoriBearingY(){
            return getHoriBearingY(address);
        }

        public int getHoriAdvance(){
            return getHoriAdvance(address);
        }

        public int getVertBearingX(){
            return getVertBearingX(address);
        }

        public int getVertBearingY(){
            return getVertBearingY(address);
        }

        public int getVertAdvance(){
            return getVertAdvance(address);
        }
    }

    public static class Stroker extends Pointer implements Disposable{
        Stroker(long address){
            super(address);
        }

        private static void set(long stroker, int radius, int lineCap, int lineJoin, int miterLimit){
            set$wasm((int)stroker, radius, lineCap, lineJoin, miterLimit);
        }

        @org.teavm.jso.JSBody(params = {"stroker", "radius", "lineCap", "lineJoin", "miterLimit"}, script = "var M = window.arcNatives;  var r = M._FreeType_Stroker_set(stroker, radius, lineCap, lineJoin, miterLimit);  ")
        private static native void set$wasm(int stroker, int radius, int lineCap, int lineJoin, int miterLimit);

        private static void done(long stroker){
            done$wasm((int)stroker);
        }

        @org.teavm.jso.JSBody(params = {"stroker"}, script = "var M = window.arcNatives;  var r = M._FreeType_Stroker_done(stroker);  ")
        private static native void done$wasm(int stroker);

        public void set(int radius, int lineCap, int lineJoin, int miterLimit){
            set(address, radius, lineCap, lineJoin, miterLimit);
        }

        @Override
        public void dispose(){
            done(address);
        }
    }
}
