source_filename = "test"
target datalayout = "e-m:e-p:64:64-i64:64-f80:128-n8:16:32:64-S128"

@global_var_403fe0 = local_unnamed_addr global i64 0
@global_var_402007 = constant [5 x i8] c"Nope\00"
@global_var_402004 = constant [3 x i8] c"OK\00"
@global_var_404018 = local_unnamed_addr global i8 0

define i64 @main(i64 %argc, i8** %argv) local_unnamed_addr {
dec_label_pc_401050:
  %rdx.0.reg2mem = alloca i64, !insn.addr !0
  %rcx.0.reg2mem = alloca i64, !insn.addr !0
  %rax.0.in.reg2mem = alloca i8, !insn.addr !0
  %0 = trunc i64 %argc to i32, !insn.addr !1
  %1 = icmp slt i32 %0, 2, !insn.addr !1
  br i1 %1, label %dec_label_pc_40108c, label %dec_label_pc_40105d, !insn.addr !1

dec_label_pc_40105d:                              ; preds = %dec_label_pc_401050
  %2 = ptrtoint i8** %argv to i64
  %3 = add i64 %2, 8, !insn.addr !2
  %4 = inttoptr i64 %3 to i64*, !insn.addr !2
  %5 = load i64, i64* %4, align 8, !insn.addr !2
  %6 = inttoptr i64 %5 to i8*, !insn.addr !3
  %7 = load i8, i8* %6, align 1, !insn.addr !3
  %8 = icmp eq i8 %7, 0, !insn.addr !4
  store i8 %7, i8* %rax.0.in.reg2mem, !insn.addr !5
  store i64 %5, i64* %rcx.0.reg2mem, !insn.addr !5
  store i64 5381, i64* %rdx.0.reg2mem, !insn.addr !5
  br i1 %8, label %dec_label_pc_40108c, label %dec_label_pc_401070, !insn.addr !5

dec_label_pc_401070:                              ; preds = %dec_label_pc_40105d, %dec_label_pc_401070
  %rdx.0.reload = load i64, i64* %rdx.0.reg2mem
  %rcx.0.reload = load i64, i64* %rcx.0.reg2mem
  %rax.0.in.reload = load i8, i8* %rax.0.in.reg2mem
  %rax.0 = zext i8 %rax.0.in.reload to i64
  %9 = add i64 %rcx.0.reload, 1, !insn.addr !6
  %10 = mul nuw nsw i64 %rdx.0.reload, 33, !insn.addr !7
  %.masked = and i64 %10, 4294967295
  %11 = xor i64 %.masked, %rax.0, !insn.addr !8
  %12 = inttoptr i64 %9 to i8*, !insn.addr !9
  %13 = load i8, i8* %12, align 1, !insn.addr !9
  %14 = icmp eq i8 %13, 0, !insn.addr !10
  %15 = icmp eq i1 %14, false, !insn.addr !11
  store i8 %13, i8* %rax.0.in.reg2mem, !insn.addr !11
  store i64 %9, i64* %rcx.0.reg2mem, !insn.addr !11
  store i64 %11, i64* %rdx.0.reg2mem, !insn.addr !11
  br i1 %15, label %dec_label_pc_401070, label %dec_label_pc_401084, !insn.addr !11

dec_label_pc_401084:                              ; preds = %dec_label_pc_401070
  %16 = icmp eq i64 %11, 439041101, !insn.addr !12
  br i1 %16, label %dec_label_pc_40109f, label %dec_label_pc_40108c, !insn.addr !13

dec_label_pc_40108c:                              ; preds = %dec_label_pc_401084, %dec_label_pc_40105d, %dec_label_pc_401050
  %17 = call i32 @puts(i8* getelementptr inbounds ([5 x i8], [5 x i8]* @global_var_402007, i64 0, i64 0)), !insn.addr !14
  br label %dec_label_pc_401098, !insn.addr !14

dec_label_pc_401098:                              ; preds = %dec_label_pc_40109f, %dec_label_pc_40108c
  ret i64 0, !insn.addr !15

dec_label_pc_40109f:                              ; preds = %dec_label_pc_401084
  %18 = call i32 @puts(i8* getelementptr inbounds ([3 x i8], [3 x i8]* @global_var_402004, i64 0, i64 0)), !insn.addr !16
  br label %dec_label_pc_401098, !insn.addr !17

; uselistorder directives
  uselistorder i64 %11, { 1, 0 }
  uselistorder i8* %rax.0.in.reg2mem, { 2, 0, 1 }
  uselistorder i64* %rcx.0.reg2mem, { 2, 0, 1 }
  uselistorder i64* %rdx.0.reg2mem, { 2, 0, 1 }
  uselistorder i32 (i8*)* @puts, { 1, 0 }
  uselistorder i64 0, { 1, 2, 0, 3, 4, 5 }
  uselistorder i8 0, { 1, 2, 0 }
  uselistorder i32 1, { 2, 1, 0 }
  uselistorder label %dec_label_pc_401070, { 1, 0 }
}

declare i32 @puts(i8*) local_unnamed_addr

!0 = !{i64 4198480}
!1 = !{i64 4198491}
!2 = !{i64 4198493}
!3 = !{i64 4198497}
!4 = !{i64 4198500}
!5 = !{i64 4198502}
!6 = !{i64 4198514}
!7 = !{i64 4198521}
!8 = !{i64 4198523}
!9 = !{i64 4198525}
!10 = !{i64 4198528}
!11 = !{i64 4198530}
!12 = !{i64 4198532}
!13 = !{i64 4198538}
!14 = !{i64 4198547}
!15 = !{i64 4198558}
!16 = !{i64 4198566}
!17 = !{i64 4198571}
