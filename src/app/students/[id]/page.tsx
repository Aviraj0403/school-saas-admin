'use client';

import { isStudentActive } from '@/lib/format';
import React, { useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import DashboardLayout from '@/components/layout/DashboardLayout';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog } from '@/components/ui/dialog';
import { Trash2, Pencil, KeyRound } from 'lucide-react';
import StudentEditDialog from '../StudentEditDialog';
import { usePermissions } from '@/hooks/usePermissions';
import { errorMessage } from '@/lib/errorMessage';
import { useStudentDetails, useDeleteStudent } from '@/hooks/queries/useStudents';
import { useStudentDues } from '@/hooks/queries/useFee';
import PageBreadcrumb from '@/components/layout/PageBreadcrumb';
import { studentsService } from '@/services/students.service';
import { analyticsService } from '@/services/analytics.service';
import { resolveMediaUrl, compressImageForProfile } from '@/lib/media';
import { canManageProfilePhotos } from '@/lib/permissions';
import { useAuthStore } from '@/store/useAuthStore';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

export default function StudentDetailsPage() {
  const params = useParams();
  const router = useRouter();
  const id = params.id as string;
  const [activeTab, setActiveTab] = useState<
    'personal' | 'guardian' | 'ledger' | 'audit_logs' | 'facilities'
  >('personal');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [confirmAction, setConfirmAction] = useState<
    null | { kind: 'delete' } | { kind: 'reset'; target: 'student' | 'guardian' }
  >(null);
  const { can, isAdmin, hasModule } = usePermissions();
  const hasFee = hasModule('fee');
  const hasTransport = hasModule('transport');
  const hasHostel = hasModule('hostel');
  const { data: student, isPending, isError } = useStudentDetails(id);
  const { data: ledgerDuesData, isPending: loadingLedger } = useStudentDues(hasFee ? id : '');
  const deleteMutation = useDeleteStudent();
  const queryClient = useQueryClient();
  const canEdit = can('student:update');
  const canDeleteStudent = can('student:delete');
  const activeUser = useAuthStore((s) => s.activeUser);
  const canEditPhoto = canManageProfilePhotos(activeUser?.role, activeUser?.isSuperAdmin ?? false);

  // Only fetched once the tab is open — the endpoint is school_admin-gated, so
  // firing it on every student page view would 403 for everyone else.
  const { data: activityData, isPending: loadingActivity } = useQuery({
    queryKey: ['activity-log', 'student', id],
    queryFn: () => analyticsService.getActivityLog(1, 50, { subjectId: id }),
    enabled: activeTab === 'audit_logs' && Boolean(id),
  });
  const activityLog = activityData?.items ?? [];

  const handlePhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingPhoto(true);
    try {
      const blob = await compressImageForProfile(file);
      if (!blob) throw new Error('Image could not be compressed under 100 KB');
      await studentsService.uploadPhoto(id, blob);
      await queryClient.invalidateQueries({ queryKey: ['students'] });
    } catch (err: any) {
      toast.error(
        err?.response?.data?.message || err?.message || 'Photo upload failed. Try a smaller image.'
      );
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleDelete = () => setConfirmAction({ kind: 'delete' });

  const resetPassword = (kind: 'student' | 'guardian') =>
    setConfirmAction({ kind: 'reset', target: kind });

  const runConfirmedAction = async () => {
    if (!confirmAction) return;
    if (confirmAction.kind === 'delete') {
      deleteMutation.mutate(id, {
        onSuccess: () => {
          setConfirmAction(null);
          toast.success('Student archived.');
          router.push('/students');
        },
        onError: (err) => toast.error(errorMessage(err, 'Could not delete student')),
      });
      return;
    }
    const target = confirmAction.target;
    setConfirmAction(null);
    try {
      const res = await studentsService.resetPassword(id, target);
      toast.success(res?.message || 'Password reset.');
    } catch (err) {
      toast.error(errorMessage(err, 'Could not reset password'));
    }
  };

  const printReceipt = (row: any) => {
    const w = window.open('', '_blank', 'width=600,height=700');
    if (!w) return toast.error('Allow pop-ups to print the receipt.');
    const esc = (v: unknown) =>
      String(v ?? '').replace(
        /[&<>"]/g,
        (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string
      );
    w.document.write(
      `<html><head><title>Fee receipt</title><style>body{font-family:sans-serif;padding:32px}td{padding:6px 12px 6px 0}h2{margin-bottom:4px}</style></head><body><h2>Fee Receipt</h2><p>${esc(fullName)} (Adm. ${esc(student.admissionNo)})</p><table><tr><td>Particulars</td><td><b>${esc(row.term)}</b></td></tr><tr><td>Reference</td><td>${esc(String(row.id).replace('paid-', '').slice(0, 8).toUpperCase())}</td></tr><tr><td>Date</td><td>${esc(new Date(row.date).toLocaleDateString())}</td></tr><tr><td>Method</td><td>${esc(row.method)}</td></tr><tr><td>Amount</td><td><b>Rs ${esc(Number(row.invoiced).toLocaleString('en-IN'))}</b></td></tr></table><script>window.onload=function(){window.print()}</script></body></html>`
    );
    w.document.close();
  };

  if (isPending) {
    return (
      <DashboardLayout>
        <PageBreadcrumb title="Students Details" subtitle="Students" />
        <div className="p-16 flex flex-col items-center justify-center gap-3 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl mt-4">
          <div className="w-10 h-10 border-4 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
          <span className="text-sm font-medium text-zinc-500">
            Loading student details profile...
          </span>
        </div>
      </DashboardLayout>
    );
  }

  if (isError || !student) {
    return (
      <DashboardLayout>
        <PageBreadcrumb title="Students Details" subtitle="Students" />
        <div className="p-12 text-center bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl mt-4">
          <i className="pi pi-exclamation-triangle text-4xl text-rose-500 mb-3"></i>
          <p className="text-zinc-900 dark:text-zinc-200 font-bold text-lg">
            Failed to Load Profile
          </p>
          <p className="text-zinc-500 text-sm mt-1">
            Student details could not be found or retrieved.
          </p>
          <Button className="mt-4" onClick={() => router.push('/students')}>
            Back to Directory
          </Button>
        </div>
      </DashboardLayout>
    );
  }

  const fullName =
    student.name ||
    `${student.firstName || ''} ${student.lastName || ''}`.trim() ||
    'Unnamed Student';

  return (
    <DashboardLayout>
      <PageBreadcrumb title="Students Details" subtitle="Students" />
      <div className="flex flex-col gap-4 pb-10">
        {/* Header Navigation & Breadcrumb */}
        <div className="flex flex-col gap-2">
          <div
            className="flex items-center gap-2 cursor-pointer text-zinc-500 hover:text-zinc-700 dark:text-zinc-400 dark:hover:text-zinc-300 transition-colors"
            onClick={() => router.push('/students')}
          >
            <i className="pi pi-arrow-left text-xs"></i>
            <span className="text-xs font-semibold uppercase tracking-wider">
              Back to Directory
            </span>
          </div>
        </div>

        {/* Profile Card Header */}
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-sm p-6 flex flex-col md:flex-row justify-between items-start md:items-center gap-6 relative overflow-hidden group">
          <div className="flex items-center gap-4 relative z-10">
            <label
              className={`group/photo relative ${canEditPhoto ? 'cursor-pointer' : ''}`}
              title={canEditPhoto ? 'Change profile photo' : fullName}
            >
              {resolveMediaUrl(student.photo) ? (
                <img
                  src={resolveMediaUrl(student.photo)!}
                  alt={fullName}
                  className="w-16 h-16 rounded-md object-cover border border-blue-100 dark:border-blue-800/30"
                />
              ) : (
                <div className="w-16 h-16 rounded-md bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400 flex items-center justify-center text-xl font-black border border-blue-100 dark:border-blue-800/30">
                  {student.firstName ? student.firstName[0] : student.name ? student.name[0] : '?'}
                  {student.lastName ? student.lastName[0] : ''}
                </div>
              )}
              {canEditPhoto && (
                <>
                  <span className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-blue-600 text-white flex items-center justify-center text-[10px] shadow">
                    {uploadingPhoto ? (
                      <i className="pi pi-spinner pi-spin" />
                    ) : (
                      <i className="pi pi-camera" />
                    )}
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={handlePhotoChange}
                    disabled={uploadingPhoto}
                  />
                </>
              )}
            </label>
            <div>
              <h1 className="text-2xl font-bold text-zinc-900 dark:text-white">{fullName}</h1>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 mt-1.5">
                <span className="text-xs text-zinc-500 font-medium">
                  Admission No:{' '}
                  <span className="font-mono font-semibold text-zinc-700 dark:text-zinc-300">
                    {student.admissionNo}
                  </span>
                </span>
                <span className="w-1.5 h-1.5 rounded-full bg-zinc-300 dark:bg-zinc-700 hidden sm:inline-block"></span>
                <span className="text-xs text-zinc-500 font-medium">
                  Class:{' '}
                  <span className="font-semibold text-blue-600 dark:text-blue-400">
                    {student.className ||
                      (student.class
                        ? `${student.class.name}${student.class.section ? ` - ${student.class.section}` : ''}`
                        : 'Not Assigned')}
                  </span>
                </span>
                <span className="w-1.5 h-1.5 rounded-full bg-zinc-300 dark:bg-zinc-700 hidden sm:inline-block"></span>
                <span className="text-xs text-zinc-500 font-medium">
                  Academic Year:{' '}
                  <span className="font-semibold text-zinc-700 dark:text-zinc-300">
                    {student.academicYear?.name || '—'}
                  </span>
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 relative z-10 self-stretch md:self-auto justify-end border-t md:border-t-0 border-zinc-100 dark:border-zinc-800 pt-4 md:pt-0">
            <Badge variant={isStudentActive(student) ? 'success' : 'warning'}>
              {isStudentActive(student) ? 'Active' : 'Inactive'}
            </Badge>
            {canEdit && (
              <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>
                <Pencil className="size-3.5" /> Edit
              </Button>
            )}
            {isAdmin && (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => resetPassword('student')}
                  title="Reset student portal password"
                >
                  <KeyRound className="size-3.5" /> Student password
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => resetPassword('guardian')}
                  title="Reset parent portal password"
                >
                  <KeyRound className="size-3.5" /> Parent password
                </Button>
              </>
            )}
            {canDeleteStudent && (
              <Button
                variant="danger"
                size="icon-sm"
                title="Remove Student"
                onClick={handleDelete}
                isLoading={deleteMutation.isPending}
              >
                <Trash2 className="size-4" />
              </Button>
            )}
          </div>
        </div>

        <StudentEditDialog student={student} isOpen={editOpen} onClose={() => setEditOpen(false)} />

        {/* Tab switch navigation (filtered by school's active modules) */}
        <div className="flex border-b border-zinc-200 dark:border-zinc-800 overflow-x-auto max-w-full">
          {[
            { id: 'personal', label: 'Personal Profile', icon: 'pi-user', show: true },
            { id: 'guardian', label: 'Parent & Guardian Info', icon: 'pi-users', show: true },
            {
              id: 'facilities',
              label:
                hasTransport && hasHostel
                  ? 'Transport & Hostel'
                  : hasTransport
                    ? 'Transport'
                    : 'Hostel',
              icon: 'pi-home',
              show: hasTransport || hasHostel,
            },
            { id: 'ledger', label: 'Academic Fee Ledger', icon: 'pi-wallet', show: hasFee },
            { id: 'audit_logs', label: 'Activity Logs', icon: 'pi-list', show: true },
          ]
            .filter((tb) => tb.show)
            .map((tb) => (
              <button
                key={tb.id}
                onClick={() => setActiveTab(tb.id as any)}
                className={`p-3 px-5 font-semibold text-xs uppercase tracking-wider transition-all border-b-2 -mb-[2px] flex items-center gap-1.5 whitespace-nowrap ${
                  activeTab === tb.id
                    ? 'border-blue-600 text-blue-600 dark:border-blue-400 dark:text-blue-400'
                    : 'border-transparent text-zinc-500 hover:text-zinc-700 dark:text-zinc-400 dark:hover:text-zinc-300'
                }`}
              >
                <i className={`pi ${tb.icon} text-[10px]`}></i>
                <span>{tb.label}</span>
              </button>
            ))}
        </div>

        {/* Dynamic tab contents */}
        {activeTab === 'personal' && (
          <div className="shadow-sm border border-zinc-200 dark:border-zinc-800 rounded-2xl bg-white dark:bg-zinc-900 overflow-hidden">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-6 p-6">
              <div>
                <label className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                  Date of Birth
                </label>
                <p className="font-medium text-zinc-900 dark:text-zinc-200 mt-1">
                  {student.dob ? new Date(student.dob).toLocaleDateString() : '—'}
                </p>
              </div>
              <div>
                <label className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                  Gender
                </label>
                <p className="font-medium text-zinc-900 dark:text-zinc-200 mt-1 capitalize">
                  {student.gender || '—'}
                </p>
              </div>
              <div>
                <label className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                  Blood Group
                </label>
                <p className="font-medium text-zinc-900 dark:text-zinc-200 mt-1 uppercase">
                  {student.bloodGroup || '—'}
                </p>
              </div>
              <div>
                <label className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                  Aadhar / National ID
                </label>
                <p className="font-medium text-zinc-900 dark:text-zinc-200 mt-1">
                  {student.aadharNo || '—'}
                </p>
              </div>
              <div>
                <label className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                  Mother Tongue
                </label>
                <p className="font-medium text-zinc-900 dark:text-zinc-200 mt-1 capitalize">
                  {student.motherTongue || '—'}
                </p>
              </div>
              <div>
                <label className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                  Roll No
                </label>
                <p className="font-medium text-zinc-900 dark:text-zinc-200 mt-1">
                  {student.rollNo || '—'}
                </p>
              </div>
              <div>
                <label className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                  Admission Date
                </label>
                <p className="font-medium text-zinc-900 dark:text-zinc-200 mt-1">
                  {student.admissionDate
                    ? new Date(student.admissionDate).toLocaleDateString()
                    : '—'}
                </p>
              </div>
              <div>
                <label className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                  Nationality / Religion
                </label>
                <p className="font-medium text-zinc-900 dark:text-zinc-200 mt-1 capitalize">
                  {[student.nationality, student.religion, student.category]
                    .filter(Boolean)
                    .join(' · ') || '—'}
                </p>
              </div>
              <div>
                <label className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                  Previous School Attended
                </label>
                <p className="font-medium text-zinc-900 dark:text-zinc-200 mt-1">
                  {student.previousSchool || '—'}
                </p>
              </div>
              {student.transferCertificateNo && (
                <div>
                  <label className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                    Transfer Certificate No
                  </label>
                  <p className="font-medium font-mono text-zinc-900 dark:text-zinc-200 mt-1">
                    {student.transferCertificateNo}
                  </p>
                </div>
              )}
              {Number(student.previousBalance) > 0 && (
                <div>
                  <label className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                    Opening Balance
                  </label>
                  <p className="font-semibold text-amber-600 dark:text-amber-400 mt-1">
                    ₹{Number(student.previousBalance).toLocaleString('en-IN')}
                  </p>
                </div>
              )}
              <div className="md:col-span-2 border-t border-zinc-100 dark:border-zinc-800 pt-5">
                <label className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                  Permanent Residential Address
                </label>
                <p className="font-medium text-zinc-900 dark:text-zinc-200 mt-1 leading-relaxed">
                  {student.address || ''} {student.city ? `, ${student.city}` : ''}{' '}
                  {student.pincode ? ` - ${student.pincode}` : ''}
                  {!student.address && !student.city && '—'}
                </p>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'guardian' && (
          <div className="shadow-sm border border-zinc-200 dark:border-zinc-800 rounded-2xl bg-white dark:bg-zinc-900 overflow-hidden">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-6 p-6">
              <div>
                <label className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                  Parent / Guardian Name
                </label>
                <p className="font-medium text-zinc-900 dark:text-zinc-200 mt-1">
                  {student.parentName || '—'}
                </p>
              </div>
              <div>
                <label className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                  Primary contact Phone
                </label>
                <p className="font-medium text-blue-600 dark:text-blue-400 mt-1">
                  {student.parentPhone || '—'}
                </p>
              </div>
              <div>
                <label className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                  Guardian Email Address
                </label>
                <p className="font-medium text-zinc-900 dark:text-zinc-200 mt-1 truncate">
                  {student.parentEmail || '—'}
                </p>
              </div>
              <div>
                <label className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                  Alternate Phone
                </label>
                <p className="font-medium text-zinc-900 dark:text-zinc-200 mt-1">
                  {student.alternatePhone || '—'}
                </p>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'ledger' && (
          <div className="shadow-sm border border-zinc-200 dark:border-zinc-800 rounded-2xl bg-white dark:bg-zinc-900 overflow-hidden p-6">
            <div className="flex flex-col gap-6">
              {/* Fees quick metrics */}
              <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                <div className="p-4 bg-zinc-50 dark:bg-zinc-950 rounded-md border border-zinc-200 dark:border-zinc-800">
                  <span className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider block">
                    Total Billed (Annual)
                  </span>
                  <span className="text-lg font-bold text-zinc-900 dark:text-white mt-1 block">
                    ₹
                    {(
                      (ledgerDuesData?.totalDue || 0) + (ledgerDuesData?.totalPaid || 0)
                    ).toLocaleString()}
                  </span>
                </div>
                <div className="p-4 bg-emerald-50 text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-400 rounded-md border border-emerald-200/50">
                  <span className="text-[10px] font-semibold uppercase tracking-wider block">
                    Fees Paid
                  </span>
                  <span className="text-lg font-bold mt-1 block">
                    ₹{(ledgerDuesData?.totalPaid || 0).toLocaleString()}
                  </span>
                </div>
                <div className="p-4 bg-red-50 text-red-700 dark:bg-red-900/20 dark:text-red-400 rounded-md border border-red-200/50 col-span-2 md:col-span-1">
                  <span className="text-[10px] font-semibold uppercase tracking-wider block">
                    Outstanding Due
                  </span>
                  <span className="text-lg font-bold mt-1 block">
                    ₹{(ledgerDuesData?.totalDue || 0).toLocaleString()}
                  </span>
                </div>
              </div>

              {/* Transactions Ledger Table */}
              {loadingLedger ? (
                <div className="p-8 text-center text-zinc-400">
                  <i className="pi pi-spin pi-spinner text-2xl"></i>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold uppercase tracking-wider border-b border-slate-200 dark:border-slate-700">
                      <tr>
                        <th className="p-3">Transaction Ref</th>
                        <th className="p-3">Term Particulars</th>
                        <th className="p-3">Due / Pay Date</th>
                        <th className="p-3">Amount</th>
                        <th className="p-3">Payment Method</th>
                        <th className="p-3">Status</th>
                        <th className="p-3 text-center">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {[
                        ...(ledgerDuesData?.outstanding || []).map((o: any) => ({
                          id: `out-${o.id}`,
                          term: o.name,
                          invoiced: o.amount,
                          date: o.createdAt,
                          method: '—',
                          status: 'DUE',
                        })),
                        ...(ledgerDuesData?.paid || []).map((p: any) => ({
                          id: `paid-${p.id}`,
                          term: p.feeStructure?.name || 'Fee Collection',
                          invoiced: p.totalAmount,
                          date: p.paidAt,
                          method: p.paymentMethod,
                          status: 'PAID',
                        })),
                      ]
                        .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
                        .map((d: any) => (
                          <tr
                            key={d.id}
                            className="hover:bg-slate-50/50 dark:hover:bg-slate-800/40"
                          >
                            <td className="p-3 font-mono font-medium text-slate-700 dark:text-slate-300">
                              {d.id
                                .replace('out-', '')
                                .replace('paid-', '')
                                .substring(0, 8)
                                .toUpperCase()}
                            </td>
                            <td className="p-3 font-medium text-slate-900 dark:text-slate-100">
                              {d.term}
                            </td>
                            <td className="p-3 text-slate-500">
                              {new Date(d.date).toLocaleDateString()}
                            </td>
                            <td className="p-3 font-mono font-medium">
                              ₹{Number(d.invoiced).toLocaleString('en-IN')}
                            </td>
                            <td className="p-3 text-slate-500">{d.method}</td>
                            <td className="p-3">
                              <Badge variant={d.status === 'PAID' ? 'success' : 'danger'}>
                                {d.status}
                              </Badge>
                            </td>
                            <td className="p-3 text-center">
                              {d.status === 'PAID' && (
                                <Button variant="ghost" size="xs" onClick={() => printReceipt(d)}>
                                  Print
                                </Button>
                              )}
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'facilities' && (hasTransport || hasHostel) && (
          <div className="shadow-sm border border-zinc-200 dark:border-zinc-800 rounded-2xl bg-white dark:bg-zinc-900 overflow-hidden">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-6 p-6">
              {hasTransport && (
                <div className="border border-zinc-100 dark:border-zinc-800 rounded-xl p-4 bg-zinc-50 dark:bg-zinc-900/50">
                  <h3 className="text-xs font-bold text-zinc-400 uppercase tracking-wider mb-3">
                    Transport Allocation
                  </h3>
                  {student.transport && student.transport.length > 0 ? (
                    student.transport.map((t: any) => (
                      <div key={t.id} className="flex flex-col gap-2">
                        <div className="flex items-center gap-2">
                          <i className="pi pi-car text-zinc-400"></i>{' '}
                          <span className="font-medium text-zinc-900 dark:text-zinc-200">
                            Route: {t.route?.name || 'N/A'}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <i className="pi pi-map-marker text-zinc-400"></i>{' '}
                          <span className="font-medium text-zinc-900 dark:text-zinc-200">
                            Pickup: {t.pickupStop?.stopName || 'N/A'}
                          </span>
                        </div>
                        {t.feeAmount && (
                          <div className="text-xs text-zinc-500 mt-1 font-semibold text-blue-600">
                            Fee: ₹{t.feeAmount}
                          </div>
                        )}
                      </div>
                    ))
                  ) : (
                    <p className="text-sm font-medium text-zinc-500 italic mt-1">
                      No transport allocated.
                    </p>
                  )}
                </div>
              )}
              {hasHostel && (
                <div className="border border-zinc-100 dark:border-zinc-800 rounded-xl p-4 bg-zinc-50 dark:bg-zinc-900/50">
                  <h3 className="text-xs font-bold text-zinc-400 uppercase tracking-wider mb-3">
                    Hostel Allocation
                  </h3>
                  {student.hostelBoarder && student.hostelBoarder.length > 0 ? (
                    student.hostelBoarder.map((h: any) => (
                      <div key={h.id} className="flex flex-col gap-2">
                        <div className="flex items-center gap-2">
                          <i className="pi pi-building text-zinc-400"></i>{' '}
                          <span className="font-medium text-zinc-900 dark:text-zinc-200">
                            Room: {h.room?.roomNumber || 'N/A'} ({h.room?.roomType || ''})
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <i className="pi pi-calendar text-zinc-400"></i>{' '}
                          <span className="font-medium text-zinc-900 dark:text-zinc-200">
                            Joined: {new Date(h.joinDate).toLocaleDateString()}
                          </span>
                        </div>
                        {h.feeAmount && (
                          <div className="text-xs text-zinc-500 mt-1 font-semibold text-blue-600">
                            Fee: ₹{h.feeAmount}
                          </div>
                        )}
                      </div>
                    ))
                  ) : (
                    <p className="text-sm font-medium text-zinc-500 italic mt-1">
                      No hostel allocated.
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'audit_logs' && (
          <div className="shadow-sm border border-zinc-200 dark:border-zinc-800 rounded-2xl bg-white dark:bg-zinc-900 overflow-hidden p-6">
            <div className="flex flex-col gap-4">
              <div className="flex justify-between items-center border-b border-zinc-100 dark:border-zinc-800 pb-3">
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-white">
                  Student Academic &amp; System Activity Trail
                </h3>
                {!loadingActivity && (
                  <span className="text-[10px] font-bold text-zinc-500 uppercase bg-zinc-100 dark:bg-zinc-800 px-2 py-0.5 rounded">
                    {activityLog.length} {activityLog.length === 1 ? 'entry' : 'entries'}
                  </span>
                )}
              </div>

              {/* This list used to be five invented events — a biometric handshake
                  at BIO-01-MAIN, a hostel allocation, a homework submission —
                  rendered under a "Roster Auditing Active" badge for whichever
                  real, named student was open. It now reads the activity_logs
                  table through /analytics/activity-log, filtered to this
                  student, and shows nothing when there is nothing. */}
              <div className="divide-y divide-zinc-100 dark:divide-zinc-800 max-h-80 overflow-y-auto">
                {loadingActivity ? (
                  <p className="py-6 text-center text-xs text-zinc-500">Loading activity…</p>
                ) : activityLog.length === 0 ? (
                  <div className="py-8 text-center flex flex-col items-center gap-2">
                    <i className="pi pi-inbox text-2xl text-zinc-300 dark:text-zinc-700"></i>
                    <p className="text-xs text-zinc-500">
                      No recorded activity for this student yet.
                    </p>
                    <p className="text-[10px] text-zinc-400 max-w-xs">
                      Entries appear here as modules write to the audit log.
                    </p>
                  </div>
                ) : (
                  activityLog.map((log: any) => (
                    <div
                      key={log.id}
                      className="py-3 flex justify-between items-start gap-4 text-xs font-medium"
                    >
                      <div>
                        <p className="text-zinc-900 dark:text-zinc-200">{log.action}</p>
                        <div className="flex gap-2 items-center text-[10px] text-zinc-500 mt-1">
                          <span className="bg-blue-50 text-blue-600 dark:bg-blue-900/20 dark:text-blue-400 px-1.5 py-0.5 rounded-sm font-bold uppercase">
                            {typeof log.subject === 'object' ? log.subject?.name : log.subject}
                          </span>
                          {log.user?.name && <span>· by {log.user.name}</span>}
                        </div>
                      </div>
                      <span className="text-[10px] text-zinc-500 font-medium whitespace-nowrap">
                        {new Date(log.createdAt).toLocaleString()}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      <Dialog
        isOpen={!!confirmAction}
        onClose={() => setConfirmAction(null)}
        title={
          confirmAction?.kind === 'delete'
            ? 'Archive Student'
            : confirmAction?.target === 'student'
              ? 'Reset Student Password'
              : 'Reset Parent Password'
        }
      >
        <p className="text-sm text-zinc-600 dark:text-zinc-300">
          {confirmAction?.kind === 'delete'
            ? 'Soft-delete this student? Their historical records will be archived.'
            : `Reset ${confirmAction?.target === 'student' ? "this student's" : "the guardian's"} portal password to the default temporary password?`}
        </p>
        <div className="mt-6 flex justify-end gap-3">
          <Button variant="outline" onClick={() => setConfirmAction(null)}>
            Cancel
          </Button>
          <Button
            variant={confirmAction?.kind === 'delete' ? 'danger' : 'primary'}
            onClick={runConfirmedAction}
            isLoading={deleteMutation.isPending}
          >
            {confirmAction?.kind === 'delete' ? 'Archive' : 'Reset Password'}
          </Button>
        </div>
      </Dialog>
    </DashboardLayout>
  );
}
