package mindustry.web.emu;

import arc.audio.*;
import org.teavm.jso.*;

/** JNI bindings for the Soloud library. */
public class Soloud{
    @org.teavm.jso.JSBody(script = "var M = window.arcNatives; var e = M._jni_take_error(); return e ? M.UTF8ToString(e) : null;")
    static native String jni$error();


    /*JNI
    #include "soloud.h"
    #include "soloud_file.h"
    #include "soloud_wav.h"
    #include "soloud_wavstream.h"
    #include "soloud_bus.h"
    #include "soloud_thread.h"
    #include "soloud_filter.h"
    #include "soloud_biquadresonantfilter.h"
    #include "soloud_echofilter.h"
    #include "soloud_lofifilter.h"
    #include "soloud_flangerfilter.h"
    #include "soloud_waveshaperfilter.h"
    #include "soloud_bassboostfilter.h"
    #include "soloud_robotizefilter.h"
    #include "soloud_freeverbfilter.h"
    #include <stdio.h>

    using namespace SoLoud;

    Soloud soloud;

    void throwError(JNIEnv* env, int result){
        jclass excClass = env->FindClass("arc/util/ArcRuntimeException");
        env->ThrowNew(excClass, soloud.getErrorString(result));
    }

    */

    static void init(){
        init$wasm();
        String error = jni$error(); if(error != null) throw new arc.util.ArcRuntimeException(error);
    }

    @org.teavm.jso.JSBody(params = {}, script = "var M = window.arcNatives;  var r = M._Soloud_init();  ")
    private static native void init$wasm();

    static void deinit(){
        deinit$wasm();
    }

    @org.teavm.jso.JSBody(params = {}, script = "var M = window.arcNatives;  var r = M._Soloud_deinit();  ")
    private static native void deinit$wasm();

    static String backendString(){
        String result = backendString$wasm();
        return result;
    }

    @org.teavm.jso.JSBody(params = {}, script = "var M = window.arcNatives;  var r = M._Soloud_backendString();  return r ? M.UTF8ToString(r) : null;")
    private static native String backendString$wasm();

    static int backendId(){
        int result = backendId$wasm();
        return result;
    }

    @org.teavm.jso.JSBody(params = {}, script = "var M = window.arcNatives;  var r = M._Soloud_backendId();  return r;")
    private static native int backendId$wasm();

    static int backendChannels(){
        int result = backendChannels$wasm();
        return result;
    }

    @org.teavm.jso.JSBody(params = {}, script = "var M = window.arcNatives;  var r = M._Soloud_backendChannels();  return r;")
    private static native int backendChannels$wasm();

    static int backendSamplerate(){
        int result = backendSamplerate$wasm();
        return result;
    }

    @org.teavm.jso.JSBody(params = {}, script = "var M = window.arcNatives;  var r = M._Soloud_backendSamplerate();  return r;")
    private static native int backendSamplerate$wasm();

    static int backendBufferSize(){
        int result = backendBufferSize$wasm();
        return result;
    }

    @org.teavm.jso.JSBody(params = {}, script = "var M = window.arcNatives;  var r = M._Soloud_backendBufferSize();  return r;")
    private static native int backendBufferSize$wasm();

    static int version(){
        int result = version$wasm();
        return result;
    }

    @org.teavm.jso.JSBody(params = {}, script = "var M = window.arcNatives;  var r = M._Soloud_version();  return r;")
    private static native int version$wasm();

    static int activeVoiceCount(){
        int result = activeVoiceCount$wasm();
        return result;
    }

    @org.teavm.jso.JSBody(params = {}, script = "var M = window.arcNatives;  var r = M._Soloud_activeVoiceCount();  return r;")
    private static native int activeVoiceCount$wasm();

    static void stopAll(){
        stopAll$wasm();
    }

    @org.teavm.jso.JSBody(params = {}, script = "var M = window.arcNatives;  var r = M._Soloud_stopAll();  ")
    private static native void stopAll$wasm();

    static void pauseAll(boolean paused){
        pauseAll$wasm(paused);
    }

    @org.teavm.jso.JSBody(params = {"paused"}, script = "var M = window.arcNatives;  var r = M._Soloud_pauseAll(paused);  ")
    private static native void pauseAll$wasm(boolean paused);

    static void biquadSet(long handle, int type, float frequency, float resonance){
        biquadSet$wasm((int)handle, type, frequency, resonance);
    }

    @org.teavm.jso.JSBody(params = {"handle", "type", "frequency", "resonance"}, script = "var M = window.arcNatives;  var r = M._Soloud_biquadSet(handle, type, frequency, resonance);  ")
    private static native void biquadSet$wasm(int handle, int type, float frequency, float resonance);

    static void echoSet(long handle, float delay, float decay, float filter){
        echoSet$wasm((int)handle, delay, decay, filter);
    }

    @org.teavm.jso.JSBody(params = {"handle", "delay", "decay", "filter"}, script = "var M = window.arcNatives;  var r = M._Soloud_echoSet(handle, delay, decay, filter);  ")
    private static native void echoSet$wasm(int handle, float delay, float decay, float filter);

    static void lofiSet(long handle, float sampleRate, float bitDepth){
        lofiSet$wasm((int)handle, sampleRate, bitDepth);
    }

    @org.teavm.jso.JSBody(params = {"handle", "sampleRate", "bitDepth"}, script = "var M = window.arcNatives;  var r = M._Soloud_lofiSet(handle, sampleRate, bitDepth);  ")
    private static native void lofiSet$wasm(int handle, float sampleRate, float bitDepth);

    static void flangerSet(long handle, float delay, float frequency){
        flangerSet$wasm((int)handle, delay, frequency);
    }

    @org.teavm.jso.JSBody(params = {"handle", "delay", "frequency"}, script = "var M = window.arcNatives;  var r = M._Soloud_flangerSet(handle, delay, frequency);  ")
    private static native void flangerSet$wasm(int handle, float delay, float frequency);

    static void waveShaperSet(long handle, float amount){
        waveShaperSet$wasm((int)handle, amount);
    }

    @org.teavm.jso.JSBody(params = {"handle", "amount"}, script = "var M = window.arcNatives;  var r = M._Soloud_waveShaperSet(handle, amount);  ")
    private static native void waveShaperSet$wasm(int handle, float amount);

    static void bassBoostSet(long handle, float amount){
        bassBoostSet$wasm((int)handle, amount);
    }

    @org.teavm.jso.JSBody(params = {"handle", "amount"}, script = "var M = window.arcNatives;  var r = M._Soloud_bassBoostSet(handle, amount);  ")
    private static native void bassBoostSet$wasm(int handle, float amount);

    static void robotizeSet(long handle, float freq, int waveform){
        robotizeSet$wasm((int)handle, freq, waveform);
    }

    @org.teavm.jso.JSBody(params = {"handle", "freq", "waveform"}, script = "var M = window.arcNatives;  var r = M._Soloud_robotizeSet(handle, freq, waveform);  ")
    private static native void robotizeSet$wasm(int handle, float freq, int waveform);

    static void freeverbSet(long handle, float mode, float roomSize, float damp, float width){
        freeverbSet$wasm((int)handle, mode, roomSize, damp, width);
    }

    @org.teavm.jso.JSBody(params = {"handle", "mode", "roomSize", "damp", "width"}, script = "var M = window.arcNatives;  var r = M._Soloud_freeverbSet(handle, mode, roomSize, damp, width);  ")
    private static native void freeverbSet$wasm(int handle, float mode, float roomSize, float damp, float width);

    static long filterBiquad(){
        long result = filterBiquad$wasm();
        return result;
    }

    @org.teavm.jso.JSBody(params = {}, script = "var M = window.arcNatives;  var r = M._Soloud_filterBiquad();  return r;")
    private static native int filterBiquad$wasm();
    static long filterEcho(){
        long result = filterEcho$wasm();
        return result;
    }

    @org.teavm.jso.JSBody(params = {}, script = "var M = window.arcNatives;  var r = M._Soloud_filterEcho();  return r;")
    private static native int filterEcho$wasm();
    static long filterLofi(){
        long result = filterLofi$wasm();
        return result;
    }

    @org.teavm.jso.JSBody(params = {}, script = "var M = window.arcNatives;  var r = M._Soloud_filterLofi();  return r;")
    private static native int filterLofi$wasm();
    static long filterFlanger(){
        long result = filterFlanger$wasm();
        return result;
    }

    @org.teavm.jso.JSBody(params = {}, script = "var M = window.arcNatives;  var r = M._Soloud_filterFlanger();  return r;")
    private static native int filterFlanger$wasm();
    static long filterBassBoost(){
        long result = filterBassBoost$wasm();
        return result;
    }

    @org.teavm.jso.JSBody(params = {}, script = "var M = window.arcNatives;  var r = M._Soloud_filterBassBoost();  return r;")
    private static native int filterBassBoost$wasm();
    static long filterWaveShaper(){
        long result = filterWaveShaper$wasm();
        return result;
    }

    @org.teavm.jso.JSBody(params = {}, script = "var M = window.arcNatives;  var r = M._Soloud_filterWaveShaper();  return r;")
    private static native int filterWaveShaper$wasm();
    static long filterRobotize(){
        long result = filterRobotize$wasm();
        return result;
    }

    @org.teavm.jso.JSBody(params = {}, script = "var M = window.arcNatives;  var r = M._Soloud_filterRobotize();  return r;")
    private static native int filterRobotize$wasm();
    static long filterFreeverb(){
        long result = filterFreeverb$wasm();
        return result;
    }

    @org.teavm.jso.JSBody(params = {}, script = "var M = window.arcNatives;  var r = M._Soloud_filterFreeverb();  return r;")
    private static native int filterFreeverb$wasm();

    static void setGlobalFilter(int index, long handle){
        setGlobalFilter$wasm(index, (int)handle);
    }

    @org.teavm.jso.JSBody(params = {"index", "handle"}, script = "var M = window.arcNatives;  var r = M._Soloud_setGlobalFilter(index, handle);  ")
    private static native void setGlobalFilter$wasm(int index, int handle);

    static void filterFade(int voice, int filter, int attribute, float value, float timeSec){
        filterFade$wasm(voice, filter, attribute, value, timeSec);
    }

    @org.teavm.jso.JSBody(params = {"voice", "filter", "attribute", "value", "timeSec"}, script = "var M = window.arcNatives;  var r = M._Soloud_filterFade(voice, filter, attribute, value, timeSec);  ")
    private static native void filterFade$wasm(int voice, int filter, int attribute, float value, float timeSec);

    static void filterSet(int voice, int filter, int attribute, float value){
        filterSet$wasm(voice, filter, attribute, value);
    }

    @org.teavm.jso.JSBody(params = {"voice", "filter", "attribute", "value"}, script = "var M = window.arcNatives;  var r = M._Soloud_filterSet(voice, filter, attribute, value);  ")
    private static native void filterSet$wasm(int voice, int filter, int attribute, float value);

    static long busNew(){
        long result = busNew$wasm();
        return result;
    }

    @org.teavm.jso.JSBody(params = {}, script = "var M = window.arcNatives;  var r = M._Soloud_busNew();  return r;")
    private static native int busNew$wasm();

    static void idSeek(int id, float seconds){
        idSeek$wasm(id, seconds);
    }

    @org.teavm.jso.JSBody(params = {"id", "seconds"}, script = "var M = window.arcNatives;  var r = M._Soloud_idSeek(id, seconds);  ")
    private static native void idSeek$wasm(int id, float seconds);

    static void idVolume(int id, float volume){
        idVolume$wasm(id, volume);
    }

    @org.teavm.jso.JSBody(params = {"id", "volume"}, script = "var M = window.arcNatives;  var r = M._Soloud_idVolume(id, volume);  ")
    private static native void idVolume$wasm(int id, float volume);

    static float idGetVolume(int id){
        float result = idGetVolume$wasm(id);
        return result;
    }

    @org.teavm.jso.JSBody(params = {"id"}, script = "var M = window.arcNatives;  var r = M._Soloud_idGetVolume(id);  return r;")
    private static native float idGetVolume$wasm(int id);

    static void idPan(int id, float pan){
        idPan$wasm(id, pan);
    }

    @org.teavm.jso.JSBody(params = {"id", "pan"}, script = "var M = window.arcNatives;  var r = M._Soloud_idPan(id, pan);  ")
    private static native void idPan$wasm(int id, float pan);

    static void idPitch(int id, float pitch){
        idPitch$wasm(id, pitch);
    }

    @org.teavm.jso.JSBody(params = {"id", "pitch"}, script = "var M = window.arcNatives;  var r = M._Soloud_idPitch(id, pitch);  ")
    private static native void idPitch$wasm(int id, float pitch);

    static void idPause(int id, boolean pause){
        idPause$wasm(id, pause);
    }

    @org.teavm.jso.JSBody(params = {"id", "pause"}, script = "var M = window.arcNatives;  var r = M._Soloud_idPause(id, pause);  ")
    private static native void idPause$wasm(int id, boolean pause);

    static boolean idGetPause(int voice){
        boolean result = idGetPause$wasm(voice);
        return result;
    }

    @org.teavm.jso.JSBody(params = {"voice"}, script = "var M = window.arcNatives;  var r = M._Soloud_idGetPause(voice);  return !!r;")
    private static native boolean idGetPause$wasm(int voice);

    static void idProtected(int id, boolean protect){
        idProtected$wasm(id, protect);
    }

    @org.teavm.jso.JSBody(params = {"id", "protect"}, script = "var M = window.arcNatives;  var r = M._Soloud_idProtected(id, protect);  ")
    private static native void idProtected$wasm(int id, boolean protect);

    static void idStop(int voice){
        idStop$wasm(voice);
    }

    @org.teavm.jso.JSBody(params = {"voice"}, script = "var M = window.arcNatives;  var r = M._Soloud_idStop(voice);  ")
    private static native void idStop$wasm(int voice);

    static void idLooping(int voice, boolean looping){
        idLooping$wasm(voice, looping);
    }

    @org.teavm.jso.JSBody(params = {"voice", "looping"}, script = "var M = window.arcNatives;  var r = M._Soloud_idLooping(voice, looping);  ")
    private static native void idLooping$wasm(int voice, boolean looping);

    static boolean idGetLooping(int voice){
        boolean result = idGetLooping$wasm(voice);
        return result;
    }

    @org.teavm.jso.JSBody(params = {"voice"}, script = "var M = window.arcNatives;  var r = M._Soloud_idGetLooping(voice);  return !!r;")
    private static native boolean idGetLooping$wasm(int voice);

    static float idPosition(int voice){
        float result = idPosition$wasm(voice);
        return result;
    }

    @org.teavm.jso.JSBody(params = {"voice"}, script = "var M = window.arcNatives;  var r = M._Soloud_idPosition(voice);  return r;")
    private static native float idPosition$wasm(int voice);

    static boolean idValid(int voice){
        boolean result = idValid$wasm(voice);
        return result;
    }

    @org.teavm.jso.JSBody(params = {"voice"}, script = "var M = window.arcNatives;  var r = M._Soloud_idValid(voice);  return !!r;")
    private static native boolean idValid$wasm(int voice);

    static long wavLoadBytes(byte[] bytes, int length){
        long result = wavLoadBytes$wasm(bytes, length);
        String error = jni$error(); if(error != null) throw new arc.util.ArcRuntimeException(error);
        return result;
    }

    @org.teavm.jso.JSBody(params = {"bytes", "length"}, script = "var M = window.arcNatives; var p_bytes = M._malloc(bytes.length * 1 || 1); M.HEAP8.set(bytes, p_bytes / 1); var r = M._Soloud_wavLoadBytes(p_bytes, length); bytes.set(M.HEAP8.subarray(p_bytes / 1, p_bytes / 1 + bytes.length)); M._free(p_bytes); return r;")
    private static native int wavLoadBytes$wasm(@JSByRef byte[] bytes, int length);

    static long wavLoadFile(String path){
        byte[] data = WebNatives.read(path); return wavLoadBytes(data, data.length);
    }

    static long streamLoadBytes(byte[] bytes, int length){
        long result = streamLoadBytes$wasm(bytes, length);
        String error = jni$error(); if(error != null) throw new arc.util.ArcRuntimeException(error);
        return result;
    }

    @org.teavm.jso.JSBody(params = {"bytes", "length"}, script = "var M = window.arcNatives; var p_bytes = M._malloc(bytes.length * 1 || 1); M.HEAP8.set(bytes, p_bytes / 1); var r = M._Soloud_streamLoadBytes(p_bytes, length); bytes.set(M.HEAP8.subarray(p_bytes / 1, p_bytes / 1 + bytes.length)); M._free(p_bytes); return r;")
    private static native int streamLoadBytes$wasm(@JSByRef byte[] bytes, int length);

    static long streamLoadFile(String path){
        byte[] data = WebNatives.read(path); return streamLoadBytes(data, data.length);
    }

    static double streamLength(long handle){
        double result = streamLength$wasm((int)handle);
        return result;
    }

    @org.teavm.jso.JSBody(params = {"handle"}, script = "var M = window.arcNatives;  var r = M._Soloud_streamLength(handle);  return r;")
    private static native double streamLength$wasm(int handle);

    static double wavLength(long handle){
        double result = wavLength$wasm((int)handle);
        return result;
    }

    @org.teavm.jso.JSBody(params = {"handle"}, script = "var M = window.arcNatives;  var r = M._Soloud_wavLength(handle);  return r;")
    private static native double wavLength$wasm(int handle);

    static void sourceDestroy(long handle){
        sourceDestroy$wasm((int)handle);
    }

    @org.teavm.jso.JSBody(params = {"handle"}, script = "var M = window.arcNatives;  var r = M._Soloud_sourceDestroy(handle);  ")
    private static native void sourceDestroy$wasm(int handle);

    static void sourceInaudible(long handle, boolean tick, boolean play){
        sourceInaudible$wasm((int)handle, tick, play);
    }

    @org.teavm.jso.JSBody(params = {"handle", "tick", "play"}, script = "var M = window.arcNatives;  var r = M._Soloud_sourceInaudible(handle, tick, play);  ")
    private static native void sourceInaudible$wasm(int handle, boolean tick, boolean play);

    static int sourcePlay(long handle){
        int result = sourcePlay$wasm((int)handle);
        return result;
    }

    @org.teavm.jso.JSBody(params = {"handle"}, script = "var M = window.arcNatives;  var r = M._Soloud_sourcePlay(handle);  return r;")
    private static native int sourcePlay$wasm(int handle);

    static int sourceCount(long handle){
        int result = sourceCount$wasm((int)handle);
        return result;
    }

    @org.teavm.jso.JSBody(params = {"handle"}, script = "var M = window.arcNatives;  var r = M._Soloud_sourceCount(handle);  return r;")
    private static native int sourceCount$wasm(int handle);

    static int sourcePlay(long handle, float volume, float pitch, float pan, boolean loop){
        int result = sourcePlay$wasm((int)handle, volume, pitch, pan, loop);
        return result;
    }

    @org.teavm.jso.JSBody(params = {"handle", "volume", "pitch", "pan", "loop"}, script = "var M = window.arcNatives;  var r = M._Soloud_sourcePlay2(handle, volume, pitch, pan, loop);  return r;")
    private static native int sourcePlay$wasm(int handle, float volume, float pitch, float pan, boolean loop);

    static int sourcePlayBus(long handle, long busHandle, float volume, float pitch, float pan, boolean loop){
        int result = sourcePlayBus$wasm((int)handle, (int)busHandle, volume, pitch, pan, loop);
        return result;
    }

    @org.teavm.jso.JSBody(params = {"handle", "busHandle", "volume", "pitch", "pan", "loop"}, script = "var M = window.arcNatives;  var r = M._Soloud_sourcePlayBus(handle, busHandle, volume, pitch, pan, loop);  return r;")
    private static native int sourcePlayBus$wasm(int handle, int busHandle, float volume, float pitch, float pan, boolean loop);

    static void sourcePriority(long handle, float priority){
        sourcePriority$wasm((int)handle, priority);
    }

    @org.teavm.jso.JSBody(params = {"handle", "priority"}, script = "var M = window.arcNatives;  var r = M._Soloud_sourcePriority(handle, priority);  ")
    private static native void sourcePriority$wasm(int handle, float priority);

    static void sourceMinConcurrentInterrupt(long handle, float value){
        sourceMinConcurrentInterrupt$wasm((int)handle, value);
    }

    @org.teavm.jso.JSBody(params = {"handle", "value"}, script = "var M = window.arcNatives;  var r = M._Soloud_sourceMinConcurrentInterrupt(handle, value);  ")
    private static native void sourceMinConcurrentInterrupt$wasm(int handle, float value);

    static void sourceMaxConcurrent(long handle, int maxConcurrent){
        sourceMaxConcurrent$wasm((int)handle, maxConcurrent);
    }

    @org.teavm.jso.JSBody(params = {"handle", "maxConcurrent"}, script = "var M = window.arcNatives;  var r = M._Soloud_sourceMaxConcurrent(handle, maxConcurrent);  ")
    private static native void sourceMaxConcurrent$wasm(int handle, int maxConcurrent);

    static void sourceConcurrentGroup(long handle, int group){
        sourceConcurrentGroup$wasm((int)handle, group);
    }

    @org.teavm.jso.JSBody(params = {"handle", "group"}, script = "var M = window.arcNatives;  var r = M._Soloud_sourceConcurrentGroup(handle, group);  ")
    private static native void sourceConcurrentGroup$wasm(int handle, int group);

    static void sourceLoop(long handle, boolean loop){
        sourceLoop$wasm((int)handle, loop);
    }

    @org.teavm.jso.JSBody(params = {"handle", "loop"}, script = "var M = window.arcNatives;  var r = M._Soloud_sourceLoop(handle, loop);  ")
    private static native void sourceLoop$wasm(int handle, boolean loop);

    static void sourceSingleInstance(long handle, boolean single){
        sourceSingleInstance$wasm((int)handle, single);
    }

    @org.teavm.jso.JSBody(params = {"handle", "single"}, script = "var M = window.arcNatives;  var r = M._Soloud_sourceSingleInstance(handle, single);  ")
    private static native void sourceSingleInstance$wasm(int handle, boolean single);

    static void sourceStop(long handle){
        sourceStop$wasm((int)handle);
    }

    @org.teavm.jso.JSBody(params = {"handle"}, script = "var M = window.arcNatives;  var r = M._Soloud_sourceStop(handle);  ")
    private static native void sourceStop$wasm(int handle);

    static void sourceFilter(long handle, int index, long filter){
        sourceFilter$wasm((int)handle, index, (int)filter);
    }

    @org.teavm.jso.JSBody(params = {"handle", "index", "filter"}, script = "var M = window.arcNatives;  var r = M._Soloud_sourceFilter(handle, index, filter);  ")
    private static native void sourceFilter$wasm(int handle, int index, int filter);

    //iOS only functions below:

    static int pauseDevice(){
        int result = pauseDevice$wasm();
        return result;
    }

    @org.teavm.jso.JSBody(params = {}, script = "var M = window.arcNatives;  var r = M._Soloud_pauseDevice();  return r;")
    private static native int pauseDevice$wasm();

    static int resumeDevice(){
        int result = resumeDevice$wasm();
        return result;
    }

    @org.teavm.jso.JSBody(params = {}, script = "var M = window.arcNatives;  var r = M._Soloud_resumeDevice();  return r;")
    private static native int resumeDevice$wasm();
}
